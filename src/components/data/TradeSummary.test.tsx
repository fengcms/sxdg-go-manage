import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { Trade } from "../../types/trade";
import { TradeSummary } from "./TradeSummary";

vi.mock("../../store/auth", () => ({
  useAuth: (select: (state: { user: { adminRole: string } }) => unknown) =>
    select({ user: { adminRole: "finance" } }),
}));

it("部分取消的结算汇总缺失时仍显示可对账的原退款", () => {
  const row: Trade = {
    id: 1,
    status: 5,
    createdAt: "",
    settlement: null,
    partialCancellationStatus: "needs_review",
    reviewIssues: [{ slotId: 99, issue: "cancellation_receipt" }, { issue: "order_refund" }],
    refunds: [
      {
        id: 10,
        orderSlotId: 99,
        status: 6,
        channelStatus: "ABNORMAL",
        createdAt: "",
        refundNo: "RF-99",
        applyAmount: "320",
        finalAmount: "310",
      },
    ],
  };
  const view = (order: Trade) => (
    <MemoryRouter>
      <TradeSummary row={order} kind="orders" />
    </MemoryRouter>
  );
  const page = render(view(row));
  expect(screen.getByText("部分取消资金待核对")).toBeTruthy();
  expect(screen.getByText("班次 #99 · 取消班次的退款成功回执待核对")).toBeTruthy();
  expect(screen.getByText("整单 · 退款仍在处理，或退款回执、所属班次待核对")).toBeTruthy();
  expect(screen.getByRole("link", { name: "RF-99" }).getAttribute("href")).toBe("/refunds/10");
  expect(
    screen.getByText(/班次 #99.*通道失败待处理.*通道异常.*申请金额 ¥320.00.*核定金额 ¥310.00/),
  ).toBeTruthy();
  page.rerender(
    view({ ...row, refunds: [{ ...row.refunds![0], status: 4, channelStatus: "SUCCESS" }] }),
  );
  expect(screen.getByText(/班次 #99.*回执待核对.*通道 待核对/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "RF-99" }).getAttribute("href")).toBe("/refunds/10");

  page.rerender(view({ ...row, reviewIssues: [] }));
  expect(screen.getByText("请核对整单资金与关联案件。")).toBeTruthy();
  page.rerender(view({ ...row, status: 7, partialCancellationStatus: "processing" }));
  expect(screen.getByText("剩余班次退款中")).toBeTruthy();
  expect(screen.queryByText("暂无已核对的结算汇总")).toBeNull();
  page.rerender(view({ ...row, status: 7, partialCancellationStatus: "failed" }));
  expect(screen.getByText("剩余班次退款处理异常")).toBeTruthy();
  expect(screen.getByRole("link", { name: "RF-99" }).getAttribute("href")).toBe("/refunds/10");
  page.rerender(
    view({
      ...row,
      partialCancellationStatus: undefined,
      reviewIssues: undefined,
      settlement: { status: 1, amount: "470", serviceFee: "30", settledAt: null },
    }),
  );
  expect(screen.queryByText("部分取消资金待核对")).toBeNull();
  expect(screen.getByText("¥470.00")).toBeTruthy();
});
