import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReconciliationCase } from "./ReconciliationCases";
import {
  ReconciliationRecovery,
  type RecoveryRecord,
  recoveryRegistrationAction,
} from "./ReconciliationRecovery";

const { state, query } = vi.hoisted(() => ({
  state: { user: { adminRole: "finance" }, items: [] as RecoveryRecord[], total: 0 },
  query: vi.fn(),
}));
vi.mock("../store/auth", () => ({
  useAuth: (select: (value: { user: typeof state.user }) => unknown) =>
    select({ user: state.user }),
}));
vi.mock("../api/admin", () => ({
  adminPath: (path: string) => path,
  useList: (path: string, params: unknown, enabled: boolean) => {
    query(path, params, enabled);
    return { data: { items: state.items, total: state.total }, isLoading: false, error: null };
  },
}));
afterEach(() => {
  cleanup();
  state.user = { adminRole: "finance" };
  state.items = [];
  state.total = 0;
  query.mockClear();
});
const row: ReconciliationCase = {
  id: 1,
  orderId: 2,
  beneficiaryRole: "provider",
  sourceKind: "wallet",
  sourceId: 3,
  originalSnapshot: {},
  reason: "核对差额",
  status: "resolved",
  version: 8,
  createdAt: "2026-12-04T02:00:00Z",
  calendarPending: true,
};
const payment = {
  id: 4,
  amountCents: 2000,
  status: "succeeded",
  seniorReview: false,
  completedAt: "2026-12-04T03:00:00Z",
};

it("仅真实完成才提供登记入口，不把批准或异常回执视为实际垫付", () => {
  for (const change of [
    { status: "ready" },
    { status: "needs_review" },
    { completedAt: undefined },
  ]) {
    const { unmount } = render(
      <ReconciliationRecovery row={row} payment={{ ...payment, ...change }} onAction={() => {}} />,
    );
    expect(screen.queryByRole("button", { name: "登记外部追偿事项" })).toBeNull();
    unmount();
  }
  render(<ReconciliationRecovery row={row} payment={payment} onAction={() => {}} />);
  expect(screen.getByRole("button", { name: "登记外部追偿事项" })).toBeTruthy();
});

it("登记固定原版本与重试标识，不允许输入已追回金额或到账状态", () => {
  const action = recoveryRegistrationAction(row);
  if (!action.build || !action.validate) throw Error("登记必须提供固定请求和验证规则");
  const first = action.build({ reference: " EXT-101 ", note: " 脱敏追踪说明 " });
  expect(first).toMatchObject({ version: 8, reference: "EXT-101", note: "脱敏追踪说明" });
  expect(first.requestKey).toBe(
    action.build({ reference: "EXT-101", note: "脱敏追踪说明" }).requestKey,
  );
  expect(action.fields?.map((field) => field.key)).toEqual(["reference", "note"]);
  expect(first).not.toHaveProperty("amountCents");
  expect(action.validate({ reference: "a".repeat(65), note: "n".repeat(256) })).toEqual({
    reference: "外部单号最多64字符",
    note: "登记说明最多255字符",
  });
});

it("客服不显示财务事项，也不发起记录查询", () => {
  state.user = { adminRole: "customer_service" };
  const { container } = render(
    <ReconciliationRecovery row={row} payment={payment} onAction={() => {}} />,
  );
  expect(container.textContent).toBe("");
  expect(query).toHaveBeenLastCalledWith(
    "reconciliation-cases/1/recovery-records",
    { page: 1, page_size: 20 },
    false,
  );
});

it("独立记录标明原垫付额，分页查看不会声称已收款", () => {
  state.items = [
    {
      id: 5,
      paymentId: 4,
      amountCents: 2000,
      actorId: 10,
      reference: "EXT-101",
      note: "追踪外部处理",
      createdAt: "2026-12-04T04:00:00Z",
    },
  ];
  state.total = 21;
  render(<ReconciliationRecovery row={row} payment={payment} onAction={() => {}} />);
  expect(screen.getByText(/原垫付金额/).textContent).toMatch(/20/);
  expect(screen.getByText("EXT-101")).toBeTruthy();
  expect(screen.getByText(/登记用于追踪外部事项/).textContent).toContain("不表示已收款");
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  expect(query).toHaveBeenLastCalledWith(
    "reconciliation-cases/1/recovery-records",
    { page: 2, page_size: 20 },
    true,
  );
});
