import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReconciliationCase } from "./ReconciliationCases";
import {
  alternativeAction,
  canReviewAlternative,
  ReconciliationAlternative,
  type AlternativeData,
} from "./ReconciliationAlternative";

const { state } = vi.hoisted(() => ({
  state: {
    user: { id: 20, adminRole: "finance" },
    data: null as AlternativeData | null,
  },
}));
vi.mock("../store/auth", () => ({
  useAuth: (select: (s: { user: typeof state.user }) => unknown) => select({ user: state.user }),
}));
vi.mock("../api/admin", () => ({
  adminPath: (path: string) => path,
  useDetail: () => ({ data: state.data, isLoading: false }),
}));
vi.mock("./ReconciliationHandling", () => ({ ReconciliationMaterialList: () => null }));
afterEach(() => {
  cleanup();
  state.user = { id: 20, adminRole: "finance" };
  state.data = null;
});

const row: ReconciliationCase = {
  id: 1,
  orderId: 2,
  beneficiaryRole: "employer",
  sourceKind: "refund",
  sourceId: 3,
  originalSnapshot: {},
  reason: "核实差额",
  status: "manual",
  version: 9,
  createdAt: "2026-12-04T10:00:00+08:00",
  calendarPending: false,
};
const payment = { id: 4, amountCents: 2000, status: "manual", seniorReview: false };
const channel = {
  id: 5,
  amountCents: 2000,
  description: "银行转账（尾号1234）",
  confirmationProofUrls: [],
  reason: "核实本人渠道",
  proposedBy: 10,
  seniorReview: false,
  status: "authorized",
  createdAt: "2026-12-04T10:00:00+08:00",
};

it("替代渠道和到账复核分人，大额需高级权限", () => {
  expect(canReviewAlternative({ id: 10, adminRole: "super_admin" }, 10, false)).toBe(false);
  expect(canReviewAlternative({ id: 20, adminRole: "customer_service" }, 10, false)).toBe(false);
  expect(canReviewAlternative({ id: 20, adminRole: "finance" }, 10, true)).toBe(false);
  expect(canReviewAlternative({ id: 20, adminRole: "super_admin" }, 10, true)).toBe(true);
  expect(canReviewAlternative(null, 10, false)).toBe(false);
});

it("登记真实凭证固定原金额和渠道，不用提交时钟冒充实际到账时间", () => {
  const action = alternativeAction(row, payment, "record_receipt", { alternativeId: 5 });
  expect(action.path).toBe("reconciliation-cases/1/payments/4/alternative");
  expect(action.fields?.find((f) => f.key === "proof")?.uploadBiz).toBe("checkin");
  expect(action.fields?.some((f) => f.key === "amount")).toBe(false);
  const values = {
    receiptReference: "actual",
    successAt: "2026-12-01T10:15",
    proof: "/uploads/checkin/actual.jpg",
    note: "已实际到账",
  };
  expect(action.build?.(values)).toEqual({
    version: 9,
    action: "record_receipt",
    alternativeId: 5,
    note: values.note,
    receiptReference: "actual",
    amountCents: 2000,
    successAt: new Date(values.successAt).toISOString(),
    proofUrls: [values.proof],
  });
  expect(action.validate?.({ ...values, successAt: "invalid" }).successAt).toBeTruthy();
  expect(action.validate?.({ ...values, successAt: "2099-01-01T00:00" }).successAt).toBeTruthy();
  expect(action.description).toContain("不再次转账");
});

it("原路状态未核清时不显示切换或另付，只允许退回待复核渠道", () => {
  state.data = {
    version: 11,
    canSwitch: false,
    alternatives: [{ ...channel, status: "pending_review" }],
    receipts: [],
  };
  render(<ReconciliationAlternative row={row} payment={payment} onAction={vi.fn()} />);
  expect(screen.getByText(/不能直接切换或另行付款/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "授权替代渠道" })).toBeNull();
  expect(screen.queryByRole("button", { name: "确认替代收款渠道" })).toBeNull();
  expect(screen.getByRole("button", { name: "退回替代渠道" })).toBeTruthy();
});

it("渠道授权不展示已到账，只登记既有实际转账，动作绑定最新版本", () => {
  state.data = { version: 12, canSwitch: true, alternatives: [channel], receipts: [] };
  const onAction = vi.fn();
  render(<ReconciliationAlternative row={row} payment={payment} onAction={onAction} />);
  expect(screen.getByText(/系统登记不会自动发起转账/)).toBeTruthy();
  expect(screen.queryByText("实际到账已核验")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "登记实际转账凭证" }));
  const spec = onAction.mock.calls[0][0];
  expect(
    spec.build({
      note: "核实",
      proof: "proof",
      successAt: "2026-12-01T10:00",
      receiptReference: "actual",
    }).version,
  ).toBe(12);
});

it("已有待核验凭证时禁止再次登记，提交人不能核验自己的到账", () => {
  state.data = {
    version: 12,
    canSwitch: true,
    alternatives: [channel],
    receipts: [
      {
        id: 6,
        alternativeId: 5,
        receiptReference: "actual",
        amountCents: 2000,
        successAt: "2026-12-04T11:00:00+08:00",
        proofUrls: [],
        reason: "已转账",
        submittedBy: 20,
        status: "pending_review",
        createdAt: "2026-12-04T11:01:00+08:00",
      },
    ],
  };
  render(<ReconciliationAlternative row={row} payment={payment} onAction={vi.fn()} />);
  expect(screen.getByText(/等待另一人核验到账/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "登记实际转账凭证" })).toBeNull();
  expect(screen.queryByRole("button", { name: "核验实际到账" })).toBeNull();
});

it("客服看不到财务收款确认和转账凭证", () => {
  state.user.adminRole = "customer_service";
  state.data = { version: 12, canSwitch: true, alternatives: [channel], receipts: [] };
  const view = render(<ReconciliationAlternative row={row} payment={payment} onAction={vi.fn()} />);
  expect(view.container.textContent).toBe("");
});
