import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReconciliationCase } from "./ReconciliationCases";
import {
  ReconciliationFundingActions,
  canReviewFundCredit,
  canReviewCorrectionPayment,
  correctionPaymentReviewAction,
  correctionPaymentAction,
  correctionPaymentStatus,
  correctionPaymentRetryAction,
  fundConfigAction,
  fundCreditAction,
  fundRegistrationAction,
  responsibilityAction,
  type ReconciliationFund,
  type ReconciliationFundCredit,
} from "./ReconciliationFunding";
const { identity } = vi.hoisted(() => ({ identity: { id: 11, adminRole: "finance" } }));
vi.mock("../store/auth", () => ({
  useAuth: (select: (state: { user: typeof identity }) => unknown) => select({ user: identity }),
}));
vi.mock("../api/admin", () => ({
  adminPath: (path: string) => path,
  useDetail: () => ({ data: [] }),
}));
afterEach(() => {
  cleanup();
  identity.adminRole = "finance";
});
const fund: ReconciliationFund = {
  id: 2,
  name: "实际已核验来源",
  reference: "bank-ref",
  budgetCents: 100000,
  caseLimitCents: 50000,
  creditedCents: 80000,
  reservedCents: 2000,
  spentCents: 0,
  availableCents: 78000,
  isActive: true,
  version: 3,
};
const row: ReconciliationCase = {
  id: 7,
  orderId: 12,
  sourceKind: "wallet",
  sourceId: 34,
  originalSnapshot: {},
  beneficiaryRole: "provider",
  reason: "核对差额",
  status: "verifying",
  version: 4,
  createdAt: "2026-12-04T10:00:00+08:00",
  materialsReady: true,
  responsibility: "platform",
  responsibilityValid: true,
  fundId: 2,
  calendarPending: true,
};

it("登记预算不提交初始余额，预算和单笔金额按整数分处理", () => {
  const action = fundRegistrationAction();
  const values = {
    name: "真实来源",
    reference: "real-ref",
    budget: "1000",
    caseLimit: "500.01",
    reason: "已核验",
  };
  expect(action.build?.(values)).toEqual({
    name: "真实来源",
    reference: "real-ref",
    budgetCents: 100000,
    caseLimitCents: 50001,
    useOriginalRefundMerchant: false,
    reason: "已核验",
  });
  expect(action.validate?.({ ...values, caseLimit: "1000.01" }).caseLimit).toBeTruthy();
  expect(action.fields?.some((field) => /balance|credited|available/.test(field.key))).toBe(false);
  expect(
    fundConfigAction(fund).validate?.({
      budget: "799",
      caseLimit: "500",
      active: "true",
      reason: "调整",
    }).budget,
  ).toBeTruthy();
});

it("到账提交保留实际流水、本人凭证与读取版本，不直接核准", () => {
  const action = fundCreditAction(fund);
  expect(action.fields?.find((field) => field.key === "proof")?.uploadBiz).toBe("checkin");
  expect(
    action.build?.({
      receiptReference: "actual",
      amount: "20.01",
      proof: "/uploads/checkin/receipt.jpg",
      reason: "已实际入账",
    }),
  ).toEqual({
    version: 3,
    receiptReference: "actual",
    amountCents: 2001,
    proofUrls: ["/uploads/checkin/receipt.jpg"],
    reason: "已实际入账",
  });
  expect(action.validate?.({ amount: "200.01" }).amount).toBeTruthy();
});

it("到账独立复核排除本人和客服，大额仅向高级复核人员提供", () => {
  const credit = {
    id: 1,
    amountCents: 50000,
    proposedBy: 11,
    status: "pending_review",
  } as ReconciliationFundCredit;
  expect(canReviewFundCredit({ id: 11, adminRole: "super_admin" }, credit)).toBe(false);
  expect(canReviewFundCredit({ id: 12, adminRole: "finance" }, credit)).toBe(false);
  expect(
    canReviewFundCredit({ id: 12, adminRole: "customer_service" }, { ...credit, amountCents: 100 }),
  ).toBe(false);
  expect(
    canReviewFundCredit({ id: 12, adminRole: "finance" }, { ...credit, amountCents: 100 }),
  ).toBe(true);
  expect(canReviewFundCredit({ id: 12, adminRole: "super_admin" }, credit)).toBe(true);
});

it("非平台责任清除资金指定，正额决定不能超过授权或可用额", () => {
  const action = responsibilityAction(row, [fund]);
  expect(
    action.build?.({ responsibility: "non_platform", fundId: "2", note: "责任待追查" }),
  ).toEqual({
    version: 4,
    action: "assess_responsibility",
    responsibility: "non_platform",
    fundId: null,
    note: "责任待追查",
  });
  const payment = correctionPaymentAction(row, fund);
  expect(payment.validate?.({ amount: "500.01", reason: "差额" }).amount).toBeTruthy();
  expect(
    correctionPaymentAction(row, { availableCents: 1000, caseLimitCents: 50000 }).validate?.({
      amount: "10.01",
    }).amount,
  ).toBeTruthy();
  expect(payment.build?.({ amount: "20.01", reason: "实际差额" })).toEqual({
    version: 4,
    amountCents: 2001,
    reason: "实际差额",
  });
});

it("责任或材料失效、来源无额度时隐藏正额决定，预留只显示待复核", () => {
  const onAction = vi.fn();
  const view = render(
    <ReconciliationFundingActions
      row={row}
      fund={{ ...fund, availableCents: 0 }}
      onAction={onAction}
    />,
  );
  expect(screen.queryByRole("button", { name: "提出独立补差决定" })).toBeNull();
  view.rerender(
    <ReconciliationFundingActions
      row={{ ...row, responsibilityValid: false }}
      fund={fund}
      onAction={onAction}
    />,
  );
  expect(screen.queryByRole("button", { name: "提出独立补差决定" })).toBeNull();
  view.rerender(<ReconciliationFundingActions row={row} fund={fund} onAction={onAction} />);
  fireEvent.click(screen.getByRole("button", { name: "提出独立补差决定" }));
  expect(onAction.mock.calls[0][0].path).toBe("reconciliation-cases/7/payments");
  identity.adminRole = "customer_service";
  view.rerender(
    <ReconciliationFundingActions
      row={{ ...row, status: "pending_review" }}
      fund={fund}
      payment={{ id: 3, status: "pending_review", amountCents: 2000, seniorReview: true }}
      onAction={onAction}
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText(/资金仍占用，以实际回执为准/)).toBeTruthy();
});

it("补差独立复核使用固定任务和案件版本，大额与提出人门禁一致", () => {
  const payment = {
    id: 3,
    amountCents: 2000,
    status: "pending_review",
    seniorReview: true,
    proposedBy: 12,
  };
  expect(canReviewCorrectionPayment({ id: 12, adminRole: "super_admin" }, payment)).toBe(false);
  expect(canReviewCorrectionPayment({ id: 11, adminRole: "finance" }, payment)).toBe(false);
  expect(canReviewCorrectionPayment({ id: 11, adminRole: "super_admin" }, payment)).toBe(true);
  const spec = correctionPaymentReviewAction(row, payment, false);
  expect(spec.path).toBe("reconciliation-cases/7/payments/3/review");
  expect(spec.body).toEqual({ version: 4, approve: false });
  expect(spec.fields?.map((field) => field.key)).toEqual(["reason"]);
});

it("普通决定由另一财务复核，通过后只显示待实际执行", () => {
  const onAction = vi.fn();
  const payment = {
    id: 3,
    amountCents: 2000,
    status: "pending_review",
    seniorReview: false,
    proposedBy: 12,
  };
  const view = render(
    <ReconciliationFundingActions
      row={{ ...row, status: "pending_review" }}
      fund={fund}
      payment={payment}
      onAction={onAction}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "通过独立补差复核" }));
  expect(onAction.mock.calls[0][0].body).toEqual({ version: 4, approve: true });
  view.rerender(
    <ReconciliationFundingActions
      row={{ ...row, status: "ready" }}
      fund={fund}
      payment={{ ...payment, status: "ready" }}
      onAction={onAction}
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText(/独立复核已通过，等待实际执行/)).toBeTruthy();
  expect(screen.queryByText("实际补差已完成")).toBeNull();
});

it("钱包失败只恢复固定原任务，回执待核对或已到账不提供重试", () => {
  const onAction = vi.fn();
  const payment = {
    id: 3,
    amountCents: 2000,
    status: "manual",
    seniorReview: false,
    proposedBy: 12,
    attemptCount: 3,
    failureCount: 3,
    executionChannel: "unassigned",
  };
  const view = render(
    <ReconciliationFundingActions
      row={{ ...row, status: "manual" }}
      fund={fund}
      payment={payment}
      onAction={onAction}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "恢复原补差任务" }));
  const spec = onAction.mock.calls[0][0];
  expect(spec.path).toBe("reconciliation-cases/7/payments/3/retry");
  expect(spec.body).toEqual({ version: 4 });
  expect(correctionPaymentRetryAction(row, payment).fields?.map((field) => field.key)).toEqual([
    "reason",
  ]);
  view.rerender(
    <ReconciliationFundingActions
      row={{ ...row, status: "resolved" }}
      fund={fund}
      payment={{ ...payment, status: "needs_review" }}
      onAction={onAction}
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText(/补差回执待核对/)).toBeTruthy();
  identity.adminRole = "customer_service";
  view.rerender(
    <ReconciliationFundingActions
      row={{ ...row, status: "manual" }}
      fund={fund}
      payment={payment}
      onAction={onAction}
    />,
  );
  expect(screen.queryByRole("button", { name: "恢复原补差任务" })).toBeNull();
});

it("实际到账必须有完成回执，不以已批准或缺时间的成功字段替代", () => {
  const payment = { id: 3, amountCents: 2000, status: "succeeded", seniorReview: false };
  expect(correctionPaymentStatus(payment)).toBe("完成回执待核对");
  expect(correctionPaymentStatus({ ...payment, completedAt: "2026-12-04T12:00:00+08:00" })).toBe(
    "实际补差已完成",
  );
  expect(correctionPaymentStatus({ ...payment, status: "ready" })).toBe(
    "独立复核已通过，等待实际执行",
  );
});

it("商户来源必须明确选择，未核实来源不自动声明可用于原路补差", () => {
  const action = fundRegistrationAction();
  const values = {
    name: "真实来源",
    reference: "real",
    budget: "1000",
    caseLimit: "100",
    reason: "已核实",
  };
  expect(action.build?.(values).useOriginalRefundMerchant).toBe(false);
  expect(
    action.build?.({ ...values, originalRefundMerchant: "true" }).useOriginalRefundMerchant,
  ).toBe(true);
});

it("雇主渠道未核实显示财务原因并保留占用，不将请求状态写成到账", () => {
  render(
    <ReconciliationFundingActions
      row={{ ...row, beneficiaryRole: "employer", status: "manual" }}
      fund={fund}
      payment={{
        id: 3,
        amountCents: 2000,
        status: "manual",
        seniorReview: false,
        failureCount: 0,
        lastError: "原交易剩余可退额度不足",
      }}
      onAction={vi.fn()}
    />,
  );
  expect(screen.getByText(/原交易剩余可退额度不足/)).toBeTruthy();
  expect(screen.getByText(/资金仍占用，以实际回执为准/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "恢复原补差任务" })).toBeNull();
});
