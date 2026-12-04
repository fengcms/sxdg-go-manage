import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import ReworkReviews from "./ReworkReviews";

vi.mock("../api/admin", () => ({
  useList: (resource: string) => ({
    data:
      resource === "rework-reviews"
        ? { total: 0, items: null }
        : {
            total: 1,
            items: [{ id: 1, kind: "cancel", caseNo: "AS202612050003", orderId: 3 }],
          },
  }),
}));
vi.mock("../store/auth", () => ({
  useAuth: (select: (state: { user: { id: number; adminRole: string } }) => unknown) =>
    select({ user: { id: 7, adminRole: "finance" } }),
}));

it("补做队列为空时仍显示其他订单的时限核查事项", () => {
  render(
    <MemoryRouter>
      <ReworkReviews />
    </MemoryRouter>,
  );
  expect(screen.getByText("暂无待审核补做案件")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "取消案件 AS202612050003" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "领取时限核查" })).toBeTruthy();
});
