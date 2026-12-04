import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ActionSpec } from "../components/feedback/ActionDialog";
import { AppealPaymentActions, type AppealPaymentCase } from "./AppealPaymentActions";

const { identity } = vi.hoisted(() => ({ identity: { id: 11, adminRole: "finance" } }));
vi.mock("../store/auth", () => ({
  useAuth: (select: (state: { user: typeof identity }) => unknown) => select({ user: identity }),
}));
vi.mock("../api/admin", () => ({ adminPath: (path: string) => path }));
afterEach(() => {
  cleanup();
  identity.id = 11;
  identity.adminRole = "finance";
});

const row: AppealPaymentCase = {
  id: 9,
  version: 3,
  claimCents: 2000,
  compensationLimitCents: 1500,
  evidenceClosed: true,
};

it("财务提出具体金额，按整数分校验上限与精度", () => {
  const onAction = vi.fn();
  render(<AppealPaymentActions row={row} onAction={onAction} onRefresh={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "提出正额赔付决定" }));
  const spec = onAction.mock.calls[0][0] as ActionSpec;
  expect(spec.path).toBe("provider-appeals/9/compensation");
  for (const amount of ["0", "15.01", "1.001", "-1", "abc"])
    expect(spec.validate?.({ amount, reason: "依据" }).amount).toBeTruthy();
  expect(spec.validate?.({ amount: "8.05", reason: "依据" })).toEqual({});
  expect(spec.build?.({ amount: "8.05", reason: "依据" })).toEqual({
    version: 3,
    amountCents: 805,
    reason: "依据",
  });
});

it("发起人看待复核状态，其他财务可提交独立复核", () => {
  const onAction = vi.fn();
  const payment = {
    id: 21,
    status: "pending_review" as const,
    amountCents: 805,
    proposedBy: 11,
    seniorReview: false,
  };
  const view = render(
    <AppealPaymentActions row={{ ...row, payment }} onAction={onAction} onRefresh={() => {}} />,
  );
  expect(screen.getByText("等待另一名财务复核")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  identity.id = 12;
  view.rerender(
    <AppealPaymentActions row={{ ...row, payment }} onAction={onAction} onRefresh={() => {}} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "复核通过赔付" }));
  expect(onAction.mock.calls[0][0].body).toEqual({ version: 3, approve: true });
});

it("累计大额仅向高级复核人员提供操作，ready只显示待入账", () => {
  const payment = {
    id: 21,
    status: "pending_review" as const,
    amountCents: 50000,
    proposedBy: 12,
    seniorReview: true,
  };
  const view = render(
    <AppealPaymentActions row={{ ...row, payment }} onAction={() => {}} onRefresh={() => {}} />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  identity.adminRole = "super_admin";
  view.rerender(
    <AppealPaymentActions row={{ ...row, payment }} onAction={() => {}} onRefresh={() => {}} />,
  );
  expect(screen.getByRole("button", { name: "复核通过赔付" })).toBeTruthy();
  view.rerender(
    <AppealPaymentActions
      row={{ ...row, payment: { ...payment, status: "ready" } }}
      onAction={() => {}}
      onRefresh={() => {}}
    />,
  );
  expect(screen.getByText("待赔付入账")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("客服、补证未结束及资金待核对均无法提出赔付", () => {
  const view = render(
    <AppealPaymentActions
      row={{ ...row, evidenceClosed: false }}
      onAction={() => {}}
      onRefresh={() => {}}
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  view.rerender(
    <AppealPaymentActions
      row={{ ...row, fundsNeedReview: true }}
      onAction={() => {}}
      onRefresh={() => {}}
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  identity.adminRole = "customer_service";
  view.rerender(<AppealPaymentActions row={row} onAction={() => {}} onRefresh={() => {}} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("人工重试沿用原资金任务及来源版本，资金待核对时隐藏重试", () => {
  const onAction = vi.fn();
  const payment = {
    id: 21,
    status: "manual" as const,
    amountCents: 805,
    proposedBy: 12,
    seniorReview: false,
    attemptCount: 3,
  };
  const view = render(
    <AppealPaymentActions row={{ ...row, payment }} onAction={onAction} onRefresh={() => {}} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "重试原赔付任务" }));
  const spec = onAction.mock.calls[0][0] as ActionSpec;
  expect(spec.path).toBe("provider-appeals/9/compensation/21/retry");
  expect(spec.body).toEqual({ version: 3 });
  expect(spec.fields?.map((field) => field.key)).toEqual(["reason"]);
  view.rerender(
    <AppealPaymentActions
      row={{ ...row, payment, fundsNeedReview: true }}
      onAction={onAction}
      onRefresh={() => {}}
    />,
  );
  expect(screen.queryByRole("button", { name: "重试原赔付任务" })).toBeNull();
});

it("双方同意的大额任务由财务承接，核对资格未开放时只读", () => {
  const onAction = vi.fn();
  const payment = {
    id: 21,
    status: "pending_decision" as const,
    amountCents: 2000,
    proposedBy: 12,
    seniorReview: true,
  };
  const view = render(
    <AppealPaymentActions
      row={{ ...row, payment, evidenceClosed: false }}
      onAction={onAction}
      onRefresh={() => {}}
    />,
  );
  expect(screen.getByText("双方已确认原申请金额，等待财务决定及高级复核。")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  view.rerender(
    <AppealPaymentActions row={{ ...row, payment }} onAction={onAction} onRefresh={() => {}} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "提出正额赔付决定" }));
  const spec = onAction.mock.calls[0][0] as ActionSpec;
  expect(spec.path).toBe("provider-appeals/9/compensation");
  expect(spec.build?.({ amount: "15.00", reason: "核对原协议" })).toEqual({
    version: 3,
    amountCents: 1500,
    reason: "核对原协议",
  });
});

it("高级人员可退回待决定方案，不能直接批准，说明对双方公开", () => {
  const onAction = vi.fn();
  const payment = {
    id: 21,
    status: "pending_decision" as const,
    amountCents: 50000,
    proposedBy: 12,
    seniorReview: true,
  };
  const view = render(
    <AppealPaymentActions row={{ ...row, payment }} onAction={onAction} onRefresh={() => {}} />,
  );
  expect(screen.queryByRole("button", { name: "退回赔付方案" })).toBeNull();
  identity.adminRole = "super_admin";
  view.rerender(
    <AppealPaymentActions row={{ ...row, payment }} onAction={onAction} onRefresh={() => {}} />,
  );
  expect(screen.queryByRole("button", { name: "复核通过赔付" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "退回赔付方案" }));
  const spec = onAction.mock.calls[0][0] as ActionSpec;
  expect(spec.path).toBe("provider-appeals/9/compensation/21/review");
  expect(spec.body).toEqual({ version: 3, approve: false });
  expect(spec.fields?.[0].label).toBe("退回说明（双方可见）");
  view.rerender(
    <AppealPaymentActions
      row={{ ...row, payment, fundsNeedReview: true }}
      onAction={onAction}
      onRefresh={() => {}}
    />,
  );
  expect(screen.queryByRole("button", { name: "退回赔付方案" })).toBeNull();
});
