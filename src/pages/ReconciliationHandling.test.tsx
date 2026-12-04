import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ActionSpec } from "../components/feedback/ActionDialog";
import type { ReconciliationCase } from "./ReconciliationCases";
import {
  ReconciliationCalendar,
  ReconciliationHandlingActions,
  ReconciliationMaterialList,
  reconciliationCalendarAction,
  reconciliationHandlingAction,
} from "./ReconciliationHandling";
const { identity } = vi.hoisted(() => ({ identity: { adminRole: "customer_service" } }));
vi.mock("../store/auth", () => ({
  useAuth: (select: (state: { user: typeof identity }) => unknown) => select({ user: identity }),
}));
vi.mock("../api/admin", () => ({
  adminPath: (path: string) => path,
  useDetail: () => ({ data: { version: 5, days: [] }, isLoading: false, error: null }),
}));
afterEach(() => {
  cleanup();
  identity.adminRole = "customer_service";
});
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
  respondedAt: "2026-12-04T11:00:00+08:00",
  materialVersion: 2,
  completedMaterialVersion: 1,
  materialsReady: false,
  calendarPending: true,
  resolutionDueAt: "2026-12-10T18:00:00+08:00",
};

it("客服可追加但不能代财务确认，当前材料未核验时不提供延期", () => {
  const onAction = vi.fn();
  const view = render(
    <ReconciliationHandlingActions row={row} onAction={onAction} onRefresh={() => {}} />,
  );
  expect(screen.queryByRole("button", { name: "财务确认材料齐全" })).toBeNull();
  expect(screen.queryByRole("button", { name: "核对时间延期" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "追加材料" }));
  const spec = onAction.mock.calls[0][0] as ActionSpec;
  expect(spec.fields?.find((field) => field.key === "imageUrl")?.uploadBiz).toBe("checkin");
  expect(spec.build?.({ note: "凭证说明", imageUrl: "/uploads/checkin/a.jpg" })).toEqual({
    version: 4,
    action: "add_material",
    note: "凭证说明",
    imageUrls: ["/uploads/checkin/a.jpg"],
  });
  identity.adminRole = "finance";
  view.rerender(
    <ReconciliationHandlingActions row={row} onAction={onAction} onRefresh={() => {}} />,
  );
  expect(screen.getByRole("button", { name: "财务确认材料齐全" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "核对时间延期" })).toBeNull();
  view.rerender(
    <ReconciliationHandlingActions
      row={{ ...row, materialsReady: true, completedMaterialVersion: 2 }}
      onAction={onAction}
      onRefresh={() => {}}
    />,
  );
  expect(screen.getByRole("button", { name: "核对时间延期" })).toBeTruthy();
  view.rerender(
    <ReconciliationHandlingActions
      row={{ ...row, status: "pending_review" }}
      onAction={onAction}
      onRefresh={() => {}}
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
});

it("延期按北京时间生成绝对时刻并保持原版本，不能改为过去或早于原截止", () => {
  const action = reconciliationHandlingAction(row, "extend_deadline", () => {});
  expect(action.build?.({ note: "等待渠道确认", dueAt: "2030-12-12T18:00" })).toEqual({
    version: 4,
    action: "extend_deadline",
    note: "等待渠道确认",
    dueAt: "2030-12-12T10:00:00.000Z",
  });
  expect(action.validate?.({ note: "说明", dueAt: "2026-01-01T10:00" }).dueAt).toBeTruthy();
  expect(action.validate?.({ note: "", dueAt: "2030-12-12T18:00" }).note).toBeTruthy();
});

it("日历逐日区分false和缺失，拒绝无效日期与重复日期", () => {
  const action = reconciliationCalendarAction(5, []);
  const values = {
    reason: "已核验安排",
    days: JSON.stringify([{ date: "2026-12-05", isWorkingDay: false }]),
  };
  expect(action.validate?.(values)).toEqual({});
  expect(action.build?.(values)).toEqual({
    version: 5,
    reason: "已核验安排",
    days: [{ date: "2026-12-05", isWorkingDay: false }],
  });
  for (const days of [
    "[]",
    "{}",
    JSON.stringify([{ date: "2026-12-05" }]),
    JSON.stringify([{ date: "2026-02-30", isWorkingDay: true }]),
    JSON.stringify([
      { date: "2026-12-05", isWorkingDay: true },
      { date: "2026-12-05", isWorkingDay: false },
    ]),
  ])
    expect(action.validate?.({ ...values, days }).days).toBeTruthy();
});

it("日历确认仅向管理员开放，材料链接限定原履约图片", () => {
  const onAction = vi.fn();
  const view = render(<ReconciliationCalendar onAction={onAction} />);
  expect(screen.queryByRole("button", { name: "确认或调整工作日历" })).toBeNull();
  identity.adminRole = "super_admin";
  view.rerender(<ReconciliationCalendar onAction={onAction} />);
  fireEvent.click(screen.getByRole("button", { name: "确认或调整工作日历" }));
  expect(onAction.mock.calls[0][0].path).toBe("reconciliation-work-calendar");
  cleanup();
  render(
    <ReconciliationMaterialList
      materials={[
        {
          id: 1,
          note: "说明",
          createdAt: "2026-12-04T10:00:00+08:00",
          imageUrls: [
            "/uploads/checkin/a.jpg",
            "javascript:alert(1)",
            "/uploads/checkin/../secret",
          ],
        },
      ]}
    />,
  );
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/uploads/checkin/a.jpg");
});
