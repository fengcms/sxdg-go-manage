import { expect, test } from "@playwright/test";

test("财务领取漏卡案件、查看补证并提交认定工时", async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      "sxdg-admin-session-v1",
      JSON.stringify({
        accessToken: "fixture",
        refreshToken: "fixture",
        expiresIn: 600,
      }),
    );
  });
  const body = {
    id: 7,
    orderId: 37,
    orderSlotId: 18,
    reason: "漏卡待核查",
    caseType: "ATTENDANCE_REVIEW",
    version: 3,
    ownerId: 0,
    seniorReview: true,
    evidenceDeadline: "2026-12-01T10:00:00+08:00",
  };
  let open = true;
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    let data: unknown = {};
    switch (url.pathname) {
      case "/api/v1/auth/me":
        data = { id: 91, nickname: "财务测试", isAdmin: true, adminRole: "finance" };
        break;
      case "/api/v1/admin/cancel-reviews":
        expect(url.searchParams.get("attendance")).toBe("true");
        data = { items: open ? [body] : [], total: open ? 1 : 0 };
        break;
      case "/api/v1/admin/cancel-reviews/7/evidence":
        data = {
          total: 1,
          items: [
            {
              id: 1,
              submittedBy: 47,
              remark: "已交付签收记录",
              imageUrls: [],
              createdAt: "2026-12-01T09:00:00+08:00",
            },
          ],
        };
        break;
      case "/api/v1/admin/cancel-reviews/7/claim":
        body.ownerId = 91;
        break;
      case "/api/v1/admin/cancel-reviews/7/decision":
        expect(route.request().postDataJSON()).toEqual({
          confirmedMinutes: 60,
          decision: "reject",
          reason: "核对签收记录",
          version: 3,
        });
        open = false;
        break;
    }
    await route.fulfill({ json: { code: 0, data } });
  });
  await page.goto(process.env.ATTENDANCE_TEST_URL ?? "/admin/attendance");
  await page.getByRole("button", { name: "查看补证" }).click();
  await expect(page.getByText("已交付签收记录")).toBeVisible();
  await page.getByRole("button", { name: "领取案件" }).click();
  await page.getByRole("button", { name: "核对操作" }).click();
  await page.getByRole("button", { name: "确认执行" }).click();
  await expect(page.getByText("负责人 #91", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "认定有效工时" }).click();
  await page.getByLabel("核查依据").fill("核对签收记录");
  await page.getByLabel("有效分钟").fill("60");
  await page.getByRole("button", { name: "核对操作" }).click();
  await page.screenshot({ path: "test-results/attendance-review.png" });
  await page.getByRole("button", { name: "确认执行" }).click();
  await expect(page.getByText("暂无待核查案件")).toBeVisible();
});
