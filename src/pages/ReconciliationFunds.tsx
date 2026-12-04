import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useDetail } from "../api/admin";
import { ActionDialog, type ActionSpec } from "../components/feedback/ActionDialog";
import { Details } from "../components/feedback/Details";
import { State } from "../components/feedback/State";
import { Button, Card } from "../components/ui";
import { dateText, money } from "../lib/utils";
import { useAuth } from "../store/auth";
import {
  canReviewFundCredit,
  fundRegistrationAction,
  fundConfigAction,
  fundCreditAction,
  fundCreditReviewAction,
  type ReconciliationFund,
  type ReconciliationFundCredit,
} from "./ReconciliationFunding";
import { ReconciliationMaterialList } from "./ReconciliationHandling";

export default function ReconciliationFunds() {
  const { id } = useParams();
  const user = useAuth((state) => state.user);
  const finance = user?.adminRole === "finance" || user?.adminRole === "super_admin";
  const [action, setAction] = useState<ActionSpec | null>(null);
  const funds = useDetail<ReconciliationFund[]>("reconciliation-funds", finance && !id);
  const detail = useDetail<{
    fund: ReconciliationFund;
    credits: ReconciliationFundCredit[];
    entries: {
      id: number;
      kind: string;
      amount_cents: number;
      source_kind: string;
      source_id: number;
      created_at: string;
    }[];
  }>(`reconciliation-funds/${id}`, finance && !!id);
  if (!finance) return <Card>当前账号无权查看纠错资金来源。</Card>;
  const current = detail.data?.fund;
  return (
    <>
      <Card>
        <h1>指定纠错资金</h1>
        <p>预算、凭证核准、额度预留与实际支出分别记录。</p>
        {id ? (
          <Link to="/reconciliation-funds">返回来源列表</Link>
        ) : (
          user?.adminRole === "super_admin" && (
            <Button onClick={() => setAction(fundRegistrationAction())}>登记指定纠错账户</Button>
          )
        )}
      </Card>
      {!id && (
        <State loading={funds.isLoading} error={funds.error} retry={() => void funds.refetch()}>
          {funds.data?.map((fund) => (
            <Card key={fund.id}>
              <Link to={`/reconciliation-funds/${fund.id}`}>
                {fund.name} #{fund.id}
              </Link>
              <p>
                账内可用纠错额度 {money(fund.availableCents / 100)} · 待处理占用{" "}
                {money(fund.reservedCents / 100)} · {fund.isActive ? "允许新占用" : "停止新占用"}
              </p>
            </Card>
          ))}
        </State>
      )}
      {id && (
        <State loading={detail.isLoading} error={detail.error} retry={() => void detail.refetch()}>
          {current && (
            <>
              <Card>
                <h2>{current.name}</h2>
                <Details
                  fields={[
                    ["实际来源标识", current.reference],
                    [
                      "原路退款商户关联",
                      current.originalRefundScope
                        ? "已核实本环境商户资金"
                        : "未核实，不能直接用于原路补差",
                    ],
                    ["累计授权预算", money(current.budgetCents / 100)],
                    ["已核准实际入账", money(current.creditedCents / 100)],
                    ["账内可用纠错额度", money(current.availableCents / 100)],
                    ["待处理占用", money(current.reservedCents / 100)],
                    ["实际补差支出", money(current.spentCents / 100)],
                    ["单笔补差上限", money(current.caseLimitCents / 100)],
                    ["状态", current.isActive ? "允许新占用" : "停止新占用"],
                  ]}
                />
                <div className="actions">
                  {user?.adminRole === "super_admin" && (
                    <Button variant="outline" onClick={() => setAction(fundConfigAction(current))}>
                      调整预算与新占用权限
                    </Button>
                  )}
                  {current.isActive && current.creditedCents < current.budgetCents && (
                    <Button onClick={() => setAction(fundCreditAction(current))}>
                      登记实际到账凭证
                    </Button>
                  )}
                </div>
              </Card>
              {detail.data?.credits.map((credit) => (
                <Card key={credit.id}>
                  <h3>
                    到账凭证 #{credit.id} ·{" "}
                    {credit.status === "approved"
                      ? "已核准到账额度"
                      : credit.status === "rejected"
                        ? "已退回"
                        : "等待其他人员复核"}
                  </h3>
                  <p>
                    实际流水 {credit.receiptReference} · {money(credit.amountCents / 100)} ·{" "}
                    {credit.reason}
                  </p>
                  <ReconciliationMaterialList
                    materials={[
                      {
                        id: credit.id,
                        note: credit.reason,
                        imageUrls: credit.proofUrls,
                        createdAt: credit.createdAt,
                      },
                    ]}
                  />
                  {canReviewFundCredit(user, credit) && (
                    <div className="actions">
                      {[true, false].map((approve) => (
                        <Button
                          key={String(approve)}
                          variant="outline"
                          onClick={() =>
                            setAction(fundCreditReviewAction(current.id, credit, approve))
                          }
                        >
                          {approve ? "核准到账额度" : "退回到账凭证"}
                        </Button>
                      ))}
                    </div>
                  )}
                </Card>
              ))}
              <Card>
                <h3>不可改写额度台账</h3>
                {detail.data?.entries.map((entry) => (
                  <p key={entry.id}>
                    #{entry.id} ·{" "}
                    {(
                      {
                        credit: "核准入账",
                        reserve: "预留额度",
                        release: "释放额度",
                        spend: "实际支出",
                      } as Record<string, string>
                    )[entry.kind] || entry.kind}{" "}
                    · {money(entry.amount_cents / 100)} · 来源 {entry.source_kind} #
                    {entry.source_id} · {dateText(entry.created_at)}
                  </p>
                ))}
              </Card>
            </>
          )}
        </State>
      )}
      {action && <ActionDialog spec={action} onClose={() => setAction(null)} />}
    </>
  );
}
