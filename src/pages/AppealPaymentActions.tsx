import Decimal from "decimal.js";
import type { ActionSpec } from "../components/feedback/ActionDialog";
import { Button } from "../components/ui";
import { adminPath } from "../api/admin";
import { money } from "../lib/utils";
import { useAuth } from "../store/auth";

export interface AppealPaymentCase {
  id: number;
  version: number;
  claimCents?: number | null;
  compensationLimitCents?: number | null;
  fundsNeedReview?: boolean;
  evidenceClosed?: boolean;
  payment?: {
    id: number;
    status: "pending_decision" | "pending_review" | "ready" | "manual" | "succeeded";
    amountCents: number;
    proposedBy: number;
    seniorReview: boolean;
    failureCount?: number;
    attemptCount?: number;
    completedAt?: string;
  };
}

export function AppealPaymentActions({
  row,
  readOnly,
  onAction,
  onRefresh,
}: {
  row: AppealPaymentCase;
  readOnly?: boolean;
  onAction: (action: ActionSpec) => void;
  onRefresh: () => void;
}) {
  const user = useAuth((state) => state.user);
  const finance = !readOnly && (user?.adminRole === "finance" || user?.adminRole === "super_admin");
  if (row.payment && row.payment.status !== "pending_decision") {
    const payment = row.payment;
    const canReview =
      finance &&
      !!user?.id &&
      user.id !== payment.proposedBy &&
      (!payment.seniorReview || user.adminRole === "super_admin") &&
      !row.fundsNeedReview;
    return (
      <div>
        <p>
          赔付任务 #{payment.id} · {money(payment.amountCents / 100)}
        </p>
        <p>
          {payment.status === "pending_review"
            ? payment.seniorReview
              ? "等待高级人员复核"
              : "等待另一名财务复核"
            : payment.status === "ready"
              ? "待赔付入账"
              : payment.status === "manual"
                ? "赔付转人工处理"
                : "赔付已入账"}
        </p>
        {payment.status === "manual" && finance && !row.fundsNeedReview && (
          <Button
            onClick={() =>
              onAction({
                title: "重试原赔付任务",
                path: adminPath(`provider-appeals/${row.id}/compensation/${payment.id}/retry`),
                method: "POST",
                body: { version: row.version },
                description: `同一赔付任务已尝试 ${payment.attemptCount ?? payment.failureCount ?? 3} 次，请先核对失败原因及原授权。`,
                fields: [
                  { key: "reason", label: "人工重试依据", type: "textarea", required: true },
                ],
                after: onRefresh,
              })
            }
          >
            重试原赔付任务
          </Button>
        )}
        {payment.status === "pending_review" &&
          canReview &&
          [true, false].map((approve) => (
            <Button
              key={String(approve)}
              onClick={() =>
                onAction({
                  title: approve ? "复核通过赔付" : "驳回复核",
                  description: `核对赔付金额 ${money(payment.amountCents / 100)} 与同案证据。`,
                  path: adminPath(`provider-appeals/${row.id}/compensation/${payment.id}/review`),
                  method: "POST",
                  body: { version: row.version, approve },
                  fields: [
                    {
                      key: "reason",
                      label: approve ? "复核依据" : "退回说明（双方可见）",
                      type: "textarea",
                      required: true,
                    },
                  ],
                  after: onRefresh,
                })
              }
            >
              {approve ? "复核通过赔付" : "驳回复核"}
            </Button>
          ))}
      </div>
    );
  }
  const pendingDecision = row.payment?.status === "pending_decision" ? row.payment : undefined;
  const decisionInfo = pendingDecision ? (
    <div>
      <p>双方已确认原申请金额，等待财务决定及高级复核。</p>
      {!readOnly &&
        user?.adminRole === "super_admin" &&
        !!user.id &&
        user.id !== pendingDecision.proposedBy &&
        !row.fundsNeedReview &&
        row.evidenceClosed && (
          <Button
            variant="outline"
            onClick={() =>
              onAction({
                title: "退回赔付方案",
                description: `退回金额 ${money(pendingDecision.amountCents / 100)} 的资金方案后，原申述继续平台核对，来源资金保持冻结。`,
                path: adminPath(
                  `provider-appeals/${row.id}/compensation/${pendingDecision.id}/review`,
                ),
                method: "POST",
                body: { version: row.version, approve: false },
                fields: [
                  {
                    key: "reason",
                    label: "退回说明（双方可见）",
                    type: "textarea",
                    required: true,
                  },
                ],
                after: onRefresh,
              })
            }
          >
            退回赔付方案
          </Button>
        )}
    </div>
  ) : null;
  const limit = row.compensationLimitCents;
  if (
    !finance ||
    row.fundsNeedReview ||
    !row.evidenceClosed ||
    !(row.claimCents && limit && limit > 0)
  )
    return decisionInfo;
  return (
    <>
      {decisionInfo}
      <Button
        onClick={() =>
          onAction({
            title: "提出正额赔付决定",
            description: `本案核对上限 ${money(limit / 100)}，提交后由另一名财务复核。`,
            path: adminPath(`provider-appeals/${row.id}/compensation`),
            method: "POST",
            fields: [
              {
                key: "amount",
                label: "赔付金额（元）",
                default: new Decimal(limit).div(100).toFixed(2),
                required: true,
              },
              { key: "reason", label: "裁定依据", type: "textarea", required: true },
            ],
            validate: (values): Record<string, string> =>
              /^\d+(\.\d{1,2})?$/.test(values.amount) &&
              new Decimal(values.amount).gt(0) &&
              new Decimal(values.amount).mul(100).lte(limit)
                ? {}
                : { amount: "请输入上限内的正额金额，最多两位小数" },
            build: (values) => ({
              version: row.version,
              amountCents: new Decimal(values.amount).mul(100).toNumber(),
              reason: values.reason,
            }),
            after: onRefresh,
          })
        }
      >
        提出正额赔付决定
      </Button>
    </>
  );
}
