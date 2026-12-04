// 聚合金额只读结算流水，未生成与待结算不会标为实收。
import { Link } from "react-router-dom";
import { actions, allowed } from "../../lib/permission";
import { channelText, refundReceiptNeedsReview, refundStatusText } from "../../lib/trade";
import { dateText, money, text } from "../../lib/utils";
import { useAuth } from "../../store/auth";
import type { Trade } from "../../types/trade";
import { Details } from "../feedback/Details";
import { Card } from "../ui";

const cancellationIssues: Record<string, string> = {
  order_amount: "订单托管金额与原班次金额合计不符",
  order_refund: "退款仍在处理，或退款回执、所属班次待核对",
  order_settlement: "存在旧整单结算记录",
  open_case: "仍有关联案件在处理中",
  frozen: "班次仍冻结",
  incomplete: "班次尚未结束",
  unverified: "资金流水或授权待核对",
  refund_source: "退款归属与原订单不符",
  settlement_credit: "班次结算与服务者入账流水不符",
  settlement_refund: "已履约退款的回执或原授权待核对",
  settlement_amount: "结算、服务费与退款合计不等于班次金额",
  cancellation_receipt: "取消班次的退款成功回执待核对",
  future: "资金记录时间晚于当前时间",
};

export function TradeSummary({ row, kind }: { row: Trade; kind: string }) {
  const role = useAuth((s) => s.user?.adminRole);
  if (kind === "refunds")
    return (
      <Card>
        <h2>退款来源</h2>
        {row.source ? (
          <Details
            fields={[
              [
                "来源",
                <Link
                  key="source"
                  to={`/${row.source.type === "order" ? "orders" : "requirements"}/${row.source.id}`}
                >
                  {row.source.type === "order" ? row.source.orderNo : `需求 #${row.source.id}`}
                </Link>,
              ],
              ["标题", text(row.source.title)],
              ...(row.source.type === "order"
                ? ([["关联订单金额", money(row.source.amount)]] as [string, React.ReactNode][])
                : []),
            ]}
          />
        ) : (
          <p>暂无来源摘要</p>
        )}
      </Card>
    );
  if (kind !== "orders") return null;
  return (
    <>
      <Card>
        <h2>交易双方</h2>
        <Details
          fields={[
            [
              "雇主",
              row.employer ? (
                <Link key="employer" to={`/users/${row.employer.id}`}>
                  {row.employer.nickname}（#{row.employer.id}）
                </Link>
              ) : (
                text(row.employerId)
              ),
            ],
            [
              "服务者",
              row.provider ? (
                <Link key="provider" to={`/users/${row.provider.id}`}>
                  {row.provider.nickname}（#{row.provider.id}）
                </Link>
              ) : (
                text(row.providerId)
              ),
            ],
          ]}
        />
      </Card>
      <Card>
        <h2>结算记录</h2>
        {row.settlement ? (
          <Details
            fields={[
              [
                "状态",
                ({ 0: "待结算", 1: "已入账", 2: "结算失败" } as Record<number, string>)[
                  row.settlement.status
                ] || `未知（${row.settlement.status}）`,
              ],
              [
                row.settlement.status === 1 ? "已入账金额" : "计划结算金额",
                money(row.settlement.amount),
              ],
              ["平台服务费", money(row.settlement.serviceFee)],
              ["入账时间", dateText(row.settlement.settledAt)],
            ]}
          />
        ) : row.partialCancellationStatus === "needs_review" ? (
          <>
            <p>部分取消资金待核对</p>
            {row.reviewIssues?.length ? (
              <ul>
                {row.reviewIssues.map(({ slotId, issue }) => (
                  <li key={`${slotId ?? "order"}:${issue}`}>
                    {slotId ? `班次 #${slotId} · ` : "整单 · "}
                    {cancellationIssues[issue] || "待核对"}
                  </li>
                ))}
              </ul>
            ) : (
              <p>请核对整单资金与关联案件。</p>
            )}
          </>
        ) : row.partialCancellationStatus === "failed" ? (
          <p>剩余班次退款处理异常</p>
        ) : row.partialCancellationStatus === "processing" ? (
          <p>剩余班次退款中</p>
        ) : (
          <p>暂无已核对的结算汇总</p>
        )}
      </Card>
      <Card>
        <h2>关联退款</h2>
        {row.refunds?.length ? (
          row.refunds.map((r) => (
            <p key={r.id}>
              {allowed(role, [...actions.refund, "customer_service"]) ? (
                <Link to={`/refunds/${r.id}`}>{r.refundNo}</Link>
              ) : (
                r.refundNo
              )}{" "}
              {r.orderSlotId ? `· 班次 #${r.orderSlotId} ` : ""}· {refundStatusText(r)} · 通道{" "}
              {refundReceiptNeedsReview(r) ? "待核对" : channelText(r.channelStatus)} · 申请金额{" "}
              {money(r.applyAmount)}
              {r.finalAmount != null && <> · 核定金额 {money(r.finalAmount)}</>}
            </p>
          ))
        ) : (
          <p>暂无关联退款</p>
        )}
      </Card>
    </>
  );
}
