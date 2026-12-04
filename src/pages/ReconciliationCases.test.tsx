import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import ReconciliationCases, {
  reconciliationIntakeAction,
  ReconciliationReadout,
  type ReconciliationCase,
} from "./ReconciliationCases";
const { identity } = vi.hoisted(() => ({ identity: { adminRole: "customer_service" } }));
vi.mock("../store/auth", () => ({
  useAuth: (select: (state: { user: typeof identity }) => unknown) => select({ user: identity }),
}));
vi.mock("../api/admin", () => ({ adminPath: (path: string) => path, useDetail: () => ({}) }));
vi.mock("../components/data/ResourceList", () => ({
  ResourceList: ({ actions }: { actions: React.ReactNode }) => <div>{actions}</div>,
}));
afterEach(() => {
  cleanup();
  identity.adminRole = "customer_service";
  vi.restoreAllMocks();
});

it("一次建案重试保持同一幂等键，只提交原记录引用与问题", () => {
  const action = reconciliationIntakeAction();
  const values = {
    orderId: "12",
    sourceId: "34",
    sourceKind: "wallet",
    beneficiaryRole: "provider",
    reason: "核对实际服务款",
  };
  const first = action.build?.(values);
  expect(action.build?.(values)).toEqual(first);
  expect(first).toEqual({
    requestKey: expect.any(String),
    orderId: 12,
    sourceId: 34,
    sourceKind: "wallet",
    beneficiaryRole: "provider",
    reason: "核对实际服务款",
  });
  expect(action.validate?.(values)).toEqual({});
  for (const invalid of ["0", "-1", "1.2", "1e3", "9007199254740992"])
    expect(action.validate?.({ ...values, sourceId: invalid }).sourceId).toBeTruthy();
  expect(action.fields?.some((field) => /amount|snapshot/i.test(field.key))).toBe(false);
});

it("客服可登记，财务只能查看", () => {
  const view = render(
    <MemoryRouter>
      <ReconciliationCases />
    </MemoryRouter>,
  );
  expect(screen.getByRole("button", { name: "登记独立纠错案" })).toBeTruthy();
  identity.adminRole = "finance";
  view.rerender(
    <MemoryRouter>
      <ReconciliationCases />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("button", { name: "登记独立纠错案" })).toBeNull();
});

it("详情只将建案显示为待核对，日历未核验时不编造绝对截止", () => {
  const row: ReconciliationCase = {
    id: 1,
    orderId: 12,
    sourceKind: "wallet",
    sourceId: 34,
    originalSnapshot: { id: 34, amount: "94.00", userId: 8 },
    beneficiaryRole: "provider",
    reason: "报酬差额",
    status: "open",
    version: 1,
    createdAt: "2026-12-04T10:00:00+08:00",
    calendarPending: true,
  };
  render(
    <MemoryRouter>
      <ReconciliationReadout row={row} />
    </MemoryRouter>,
  );
  expect(screen.getByText("已登记待核对")).toBeTruthy();
  expect(screen.getByText("1个工作日内响应，具体时间待工作日历核验")).toBeTruthy();
  expect(screen.getByText("94.00")).toBeTruthy();
  expect(screen.queryByText("赔付已到账")).toBeNull();
});
