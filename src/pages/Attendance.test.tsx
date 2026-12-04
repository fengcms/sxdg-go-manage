import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Attendance from "./Attendance";

const { useList } = vi.hoisted(() => ({ useList: vi.fn() }));
vi.mock("../api/admin", () => ({
  adminPath: (path: string) => path,
  useList,
}));
vi.mock("../store/auth", () => ({
  useAuth: (select: (state: { user: { adminRole: string } }) => unknown) =>
    select({ user: { adminRole: "finance" } }),
}));

afterEach(cleanup);

it("切换至已裁定时从第一页读取结案，保留原金额和裁定依据", () => {
  useList.mockImplementation((resource: string, query: { status?: string }) => {
    if (query.status !== "closed") return { data: { items: [], total: 0 } };
    return {
      data: {
        total: 1,
        items: [
          {
            id: 2,
            orderId: 41,
            orderSlotId: 101,
            kind: "SETTLEMENT",
            reason: "原申请",
            claimCents: 805,
            decision: "reject",
            decidedAt: "2026-12-04T09:00:00+08:00",
            finding: "核对有效履约材料",
          },
        ],
      },
    };
  });
  render(
    <MemoryRouter>
      <Attendance appeals />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "已裁定" }));
  expect(useList).toHaveBeenLastCalledWith("provider-appeals", {
    page: 1,
    page_size: 20,
    attendance: undefined,
    status: "closed",
  });
  expect(screen.getByRole("link", { name: "订单 #41" }).getAttribute("href")).toBe("/orders/41");
  expect(screen.getByText("申请赔付 ¥8.05")).toBeTruthy();
  expect(screen.getByText("裁定依据 核对有效履约材料")).toBeTruthy();
  expect(screen.queryByText("托管余款待核对。")).toBeNull();
  expect(screen.queryByRole("button", { name: "驳回申述" })).toBeNull();
  expect(screen.getByRole("button", { name: "查看补证" })).toBeTruthy();
});

it("区分金额快照和无赔付资格，按服务端补证状态显示裁定按钮", () => {
  const common = {
    kind: "SETTLEMENT",
    orderId: 41,
    orderSlotId: 101,
    reason: "核对交付",
    evidenceDeadline: "2026-11-01T09:00:00+08:00",
  };
  const items = [
    {
      ...common,
      id: 1,
      claimCents: 805,
      slotEscrowCents: 500,
      orderEscrowCents: 2500,
      compensationLimitCents: 500,
      settlementPreview: {
        compensationCents: 500,
        settlementGrossCents: 5000,
        feeCents: 300,
        providerNetCents: 4700,
        unservedRefundCents: 0,
      },
      evidenceClosed: true,
    },
    { ...common, id: 2, claimCents: null, evidenceClosed: true },
    { ...common, id: 3, claimCents: 0, canSupportWithoutCompensation: true, evidenceClosed: true },
    { ...common, id: 4, claimCents: 0, canSupportWithoutCompensation: true, evidenceClosed: false },
    { ...common, id: 5, claimCents: 0, evidenceClosed: true, fundsNeedReview: true },
    { ...common, id: 6, claimCents: 310, evidenceClosed: false },
  ];
  useList.mockReturnValue({ data: { items, total: items.length } });
  render(<Attendance appeals />);
  expect(screen.getByText("申请赔付 ¥8.05")).toBeTruthy();
  expect(
    screen.getByText("托管核对上限 ¥5.00 · 班次未占用托管 ¥5.00 · 整单未占用托管 ¥25.00"),
  ).toBeTruthy();
  expect(screen.getByText("服务者预计结算 ¥47.00")).toBeTruthy();
  expect(screen.getByText("服务费 ¥3.00")).toBeTruthy();
  expect(screen.getByText("未服务预计退款 ¥0.00")).toBeTruthy();
  expect(screen.getByText("托管余款待核对。")).toBeTruthy();
  expect(screen.getByText("存量案件，缺少申请金额快照")).toBeTruthy();
  expect(screen.getAllByText("无赔付申请")).toHaveLength(3);
  const pendingFunds = screen.getByText("班次资金待核对，当前不可裁定。");
  const fundsCard = within(pendingFunds.parentElement as HTMLElement);
  expect(fundsCard.getByText("结算申述 #5")).toBeTruthy();
  expect(fundsCard.getByRole("button", { name: "查看补证" })).toBeTruthy();
  expect(fundsCard.queryByRole("button", { name: "驳回申述" })).toBeNull();
  const support = screen.getByRole("button", { name: "支持申述并恢复履约" });
  expect(
    within(support.parentElement?.parentElement as HTMLElement).getByText("结算申述 #3"),
  ).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "驳回申述" })).toHaveLength(3);
});

it("可以查看首批之后的申述补证，切换案件时从第一页重新读取", () => {
  const common = {
    kind: "SETTLEMENT",
    orderId: 41,
    orderSlotId: 101,
    reason: "核对交付",
    evidenceDeadline: "2026-11-01T09:00:00+08:00",
  };
  const material = { id: 1, submittedBy: 11, imageUrls: [], createdAt: common.evidenceDeadline };
  useList.mockImplementation((resource: string, query: { page?: number }) => {
    if (resource === "provider-appeals/1/evidence") {
      return {
        data: {
          total: 101,
          items: [{ ...material, remark: query.page === 2 ? "第 101 条补证" : "首批补证" }],
        },
      };
    }
    if (resource === "provider-appeals/2/evidence") {
      return { data: { total: 1, items: [{ ...material, remark: "另一个案件的补证" }] } };
    }
    return {
      data: {
        total: 2,
        items: [
          { ...common, id: 1 },
          { ...common, id: 2 },
        ],
      },
    };
  });
  render(<Attendance appeals />);
  const [firstCase, secondCase] = screen.getAllByRole("button", { name: "查看补证" });
  fireEvent.click(firstCase);
  expect(screen.getByText("首批补证")).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "每页条数" }), {
    target: { value: "100" },
  });
  const pagination = within(screen.getByRole("navigation", { name: "分页" }));
  fireEvent.click(pagination.getByRole("button", { name: "下一页" }));
  expect(screen.getByText("第 101 条补证")).toBeTruthy();
  expect(useList).toHaveBeenCalledWith("provider-appeals/1/evidence", { page: 2, page_size: 100 });
  fireEvent.click(secondCase);
  expect(screen.queryByText("第 101 条补证")).toBeNull();
  expect(screen.getByText("另一个案件的补证")).toBeTruthy();
  expect(useList).toHaveBeenCalledWith("provider-appeals/2/evidence", { page: 1, page_size: 20 });
});

it.each([false, true])("时限异常案件保留证据入口并转入独立核查（申述：%s）", (appeals) => {
  const common = {
    orderId: 41,
    orderSlotId: 101,
    caseType: "NO_SHOW_REVIEW",
    kind: "SETTLEMENT",
    reason: "核对交付",
    claimCents: 0,
    canSupportWithoutCompensation: true,
    evidenceClosed: true,
    evidenceDeadline: "2026-11-01T09:00:00+08:00",
  };
  const items = [
    { ...common, id: 1, ownerId: 18 },
    {
      ...common,
      id: 2,
      ownerId: 18,
      dataException: true,
      evidenceDeadline: "0001-01-01T00:00:00Z",
      seniorReview: true,
    },
    {
      ...common,
      id: 3,
      dataException: true,
      evidenceDeadline: undefined,
      payment: { id: 25, status: "manual", amountCents: 500, proposedBy: 12 },
    },
  ];
  useList.mockReturnValue({ data: { items, total: items.length } });
  render(
    <MemoryRouter>
      <Attendance appeals={appeals} />
    </MemoryRouter>,
  );
  const label = appeals ? "结算申述" : "未到岗核查";
  const card = (id: number) =>
    within(screen.getByRole("heading", { name: `${label} #${id}` }).parentElement as HTMLElement);
  const decision = appeals ? "驳回申述" : "确认未到岗";
  expect(card(1).getByRole("button", { name: decision })).toBeTruthy();
  for (const id of [2, 3]) {
    const exception = card(id);
    expect(exception.getByText("时限待人工核对，班次和资金保持冻结")).toBeTruthy();
    expect(exception.getByRole("link", { name: "查看订单时限核查" }).getAttribute("href")).toBe(
      "/rework-reviews",
    );
    expect(exception.getByRole("button", { name: "查看补证" })).toBeTruthy();
    expect(exception.queryByText(/补证截止|高级人工核查/)).toBeNull();
    expect(exception.queryByRole("button", { name: decision })).toBeNull();
    expect(exception.queryByRole("button", { name: "领取案件" })).toBeNull();
    expect(exception.queryByRole("button", { name: "支持申述并恢复履约" })).toBeNull();
  }
  if (appeals) {
    expect(card(3).getByText("赔付任务 #25 · ¥5.00")).toBeTruthy();
    expect(card(3).queryByRole("button", { name: "重试原赔付任务" })).toBeNull();
  }
});

it("旧服务返回空补证时仍可查看独立时限核查", () => {
  useList.mockImplementation((resource: string) => ({
    data: resource.endsWith("/evidence")
      ? { total: 0, items: null }
      : {
          total: 1,
          items: [{ id: 1, orderId: 41, orderSlotId: 101, dataException: true }],
        },
  }));
  render(
    <MemoryRouter>
      <Attendance />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: "查看补证" }));
  expect(screen.getByText("暂无补证")).toBeTruthy();
  expect(screen.getByRole("link", { name: "查看订单时限核查" })).toBeTruthy();
});
