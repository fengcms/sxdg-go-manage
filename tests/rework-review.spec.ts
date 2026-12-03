import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

type Role = "finance" | "customer_service";
const openCase = {
  id: 7,
  orderId: 37,
  orderSlotId: 18,
  reason: "补齐交接清单",
  evidenceDeadline: "2026-12-03T09:00:00+08:00",
  evidenceCount: 0,
};
const frozenSnapshot = {
  request: {
    party: 47,
    reason: "补齐交接清单",
    reasonCode: "handover",
    openedAt: "2026-12-02T09:00:00+08:00",
  },
  shift: { slot_date: "2026-12-02", time_start: "09:00", time_end: "17:00" },
  checkins: [
    {
      id: 8,
      checkin_type: "end",
      created_at: "2026-12-02T17:00:00+08:00",
      in_range: true,
      remark: "已交接展台",
      image_urls: ["/uploads/checkin/verified.jpg", "javascript:alert(1)"],
    },
  ],
  evidence: [],
};
async function fixtures(page: Page, role: Role, initial: "waiting" | "ready" | "frozen") {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      "sxdg-admin-session-v1",
      JSON.stringify({ accessToken: "fixture", refreshToken: "fixture", expiresIn: 600 }),
    );
  });
  let stage: "waiting" | "ready" | "frozen" | "closed" = initial;
  const calls: unknown[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = {};
    if (path === "/api/v1/auth/me")
      data = { id: 91, nickname: "审核样例", isAdmin: true, adminRole: role };
    if (path === "/api/v1/admin/rework-reviews")
      data = {
        items:
          stage === "closed"
            ? []
            : [
                {
                  ...openCase,
                  version: stage === "frozen" ? 4 : 3,
                  canFreezeEvidence: stage === "ready",
                  ...(stage === "frozen" && {
                    evidenceVersion: 4,
                    evidenceSnapshot: frozenSnapshot,
                  }),
                },
              ],
        total: stage === "closed" ? 0 : 1,
      };
    if (path === "/api/v1/admin/rework-reviews/7/decision") {
      const payload = route.request().postDataJSON();
      calls.push(payload);
      if (payload.decision === "freeze_evidence" && stage === "ready") stage = "frozen";
      else if (["approve", "reject"].includes(payload.decision) && stage === "frozen")
        stage = "closed";
      else throw new Error("非法的审核操作");
    }
    await route.fulfill({ json: { code: 0, data } });
  });
  await page.goto(process.env.REWORK_TEST_URL ?? "/admin/rework-reviews");
  return calls;
}

test("财务冻结空补证快照，核对原始履约，再用两个版本裁定", async ({ page }) => {
  const calls = await fixtures(page, "finance", "ready");
  await expect(page.getByRole("button", { name: "支持继续补做" })).toHaveCount(0);
  await page.getByRole("button", { name: "冻结证据快照" }).click();
  await page.getByLabel("冻结说明").fill("补证窗口已结束");
  await page.getByRole("button", { name: "核对操作" }).click();
  await page.getByRole("button", { name: "确认执行" }).click();
  await page.getByRole("button", { name: "查看证据快照" }).click();
  await expect(page.getByText("补证期内双方均未追加凭证")).toBeVisible();
  await expect(page.getByText(/已交接展台/)).toBeVisible();
  await expect(page.getByRole("link", { name: "凭证 1" })).toHaveAttribute(
    "href",
    "/uploads/checkin/verified.jpg",
  );
  await expect(page.getByRole("link", { name: "凭证 2" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/rework-evidence-snapshot.png", fullPage: true });
  await page.getByRole("button", { name: "支持继续补做" }).click();
  await page.getByLabel("裁定依据").fill("已核对班次记录");
  await page.getByRole("button", { name: "核对操作" }).click();
  await page.getByRole("button", { name: "确认执行" }).click();
  await expect(page.getByText("暂无待审核补做案件")).toBeVisible();
  expect(calls).toEqual([
    { decision: "freeze_evidence", version: 3, reason: "补证窗口已结束" },
    { decision: "approve", version: 4, evidenceVersion: 4, reason: "已核对班次记录" },
  ]);
});

test("客服只可查看快照，财务在补证期内无法冻结或裁定", async ({ page }) => {
  await fixtures(page, "customer_service", "frozen");
  await page.getByRole("button", { name: "查看证据快照" }).click();
  await expect(page.getByText("补证期内双方均未追加凭证")).toBeVisible();
  await expect(page.getByRole("button", { name: "驳回补做申请" })).toHaveCount(0);
});

test("补证未结束时隐藏财务操作", async ({ page }) => {
  await fixtures(page, "finance", "waiting");
  await expect(page.getByText("等待补证")).toBeVisible();
  await expect(page.getByRole("button", { name: "冻结证据快照" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "支持继续补做" })).toHaveCount(0);
});
