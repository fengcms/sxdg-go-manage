import Decimal from "decimal.js";
import { useDetail, adminPath } from "../api/admin";
import type { ActionSpec } from "../components/feedback/ActionDialog";
import { Button } from "../components/ui";
import { dateText } from "../lib/utils";
import { useAuth } from "../store/auth";
import type { ReconciliationCase } from "./ReconciliationCases";

export interface ReconciliationFund {
  id: number;
  name: string;
  reference: string;
  originalRefundScope?: string;
  budgetCents: number;
  caseLimitCents: number;
  creditedCents: number;
  reservedCents: number;
  spentCents: number;
  availableCents: number;
  isActive: boolean;
  version: number;
}
export type ReconciliationFundSummary = Pick<
  ReconciliationFund,
  "id" | "name" | "availableCents" | "caseLimitCents" | "isActive"
>;
export interface ReconciliationFundCredit {
  id: number;
  amountCents: number;
  proofUrls: string[];
  receiptReference: string;
  reason: string;
  proposedBy: number;
  status: string;
  version: number;
  createdAt: string;
}
export const cents = (value: string) => new Decimal(value).mul(100).toNumber();
export function moneyErrors(
  values: Record<string, string>,
  keys: string[],
  limit = 999999999999,
): Record<string, string> {
  return Object.fromEntries(
    keys
      .filter(
        (key) =>
          !/^\d+(\.\d{1,2})?$/.test(values[key] || "") ||
          !new Decimal(values[key]).gt(0) ||
          new Decimal(values[key]).mul(100).gt(limit),
      )
      .map((key) => [key, "请输入范围内的正额金额，最多两位小数"]),
  );
}

export function fundRegistrationAction(): ActionSpec {
  return {
    title: "登记指定纠错账户",
    path: adminPath("reconciliation-funds"),
    method: "POST",
    description:
      "登记实际资金来源和授权预算。新账户可用额度为零，实际到账凭证经不同人员核准后才增加额度。",
    fields: [
      { key: "name", label: "资金来源名称", required: true },
      { key: "reference", label: "实际账户标识（按财务已核验资料填写）", required: true },
      { key: "budget", label: "累计核准入账预算（元）", required: true },
      { key: "caseLimit", label: "单笔补差授权上限（元）", required: true },
      {
        key: "originalRefundMerchant",
        label: "实际来源是否对应本环境已配置的退款商户资金",
        type: "select",
        default: "false",
        options: [
          { value: "false", label: "尚未核实或其他来源" },
          { value: "true", label: "已核实对应当前退款商户资金" },
        ],
      },
      { key: "reason", label: "来源与预算核验依据", type: "textarea", required: true },
    ],
    validate: (values) => {
      const errors = moneyErrors(values, ["budget", "caseLimit"]);
      if (!Object.keys(errors).length && cents(values.caseLimit) > cents(values.budget))
        errors.caseLimit = "单笔授权不能超过预算";
      return errors;
    },
    build: (values) => ({
      name: values.name,
      reference: values.reference,
      budgetCents: cents(values.budget),
      caseLimitCents: cents(values.caseLimit),
      useOriginalRefundMerchant: values.originalRefundMerchant === "true",
      reason: values.reason,
    }),
  };
}

export function fundConfigAction(fund: ReconciliationFund): ActionSpec {
  return {
    title: "调整纠错来源授权",
    path: adminPath(`reconciliation-funds/${fund.id}`),
    method: "PUT",
    description: "调整预算或是否允许新的占用。实际来源与已发生的额度记录保留。",
    fields: [
      {
        key: "budget",
        label: "累计核准入账预算（元）",
        default: new Decimal(fund.budgetCents).div(100).toFixed(2),
        required: true,
      },
      {
        key: "caseLimit",
        label: "单笔补差上限（元）",
        default: new Decimal(fund.caseLimitCents).div(100).toFixed(2),
        required: true,
      },
      {
        key: "active",
        label: "允许新的占用",
        type: "select",
        default: String(fund.isActive),
        required: true,
        options: [
          { value: "true", label: "允许" },
          { value: "false", label: "停止新占用" },
        ],
      },
      { key: "reason", label: "调整依据", type: "textarea", required: true },
    ],
    validate: (values) => {
      const errors = moneyErrors(values, ["budget", "caseLimit"]);
      if (!Object.keys(errors).length) {
        if (cents(values.budget) < fund.creditedCents) errors.budget = "预算不能低于已经核准的入账";
        if (cents(values.caseLimit) > cents(values.budget))
          errors.caseLimit = "单笔授权不能超过预算";
      }
      return errors;
    },
    build: (values) => ({
      version: fund.version,
      budgetCents: cents(values.budget),
      caseLimitCents: cents(values.caseLimit),
      isActive: values.active === "true",
      reason: values.reason,
    }),
  };
}

export function fundCreditAction(fund: ReconciliationFund): ActionSpec {
  return {
    title: "登记实际到账凭证",
    path: adminPath(`reconciliation-funds/${fund.id}/credits`),
    method: "POST",
    description:
      "据实际到账流水和本人上传凭证提出核准，由另一名财务复核。此操作不会发起充值或银行转账。",
    fields: [
      { key: "receiptReference", label: "实际到账流水唯一标识", required: true },
      { key: "amount", label: "实际到账金额（元）", required: true },
      {
        key: "proof",
        label: "本人上传的到账凭证",
        type: "image",
        uploadBiz: "checkin",
        required: true,
      },
      { key: "reason", label: "到账核验说明", type: "textarea", required: true },
    ],
    validate: (values) => moneyErrors(values, ["amount"], fund.budgetCents - fund.creditedCents),
    build: (values) => ({
      version: fund.version,
      receiptReference: values.receiptReference,
      amountCents: cents(values.amount),
      proofUrls: [values.proof],
      reason: values.reason,
    }),
  };
}

export function canReviewFundCredit(
  user: { id?: number; adminRole?: string | null } | undefined | null,
  credit: ReconciliationFundCredit,
) {
  return (
    !!user?.id &&
    ["finance", "super_admin"].includes(user.adminRole || "") &&
    user.id !== credit.proposedBy &&
    credit.status === "pending_review" &&
    (credit.amountCents < 50000 || user.adminRole === "super_admin")
  );
}

export function fundCreditReviewAction(
  fundId: number,
  credit: ReconciliationFundCredit,
  approve: boolean,
): ActionSpec {
  return {
    title: approve ? "核准到账额度" : "退回到账凭证",
    path: adminPath(`reconciliation-funds/${fundId}/credits/${credit.id}/review`),
    method: "POST",
    description: `核对实际到账流水 ${credit.receiptReference}、金额 ¥${new Decimal(credit.amountCents).div(100).toFixed(2)} 和原凭证。`,
    body: { version: credit.version, approve },
    fields: [{ key: "reason", label: "独立复核依据", type: "textarea", required: true }],
  };
}

export function responsibilityAction(
  row: ReconciliationCase,
  funds: ReconciliationFund[],
): ActionSpec {
  return {
    title: "核定责任与指定资金",
    path: adminPath(`reconciliation-cases/${row.id}/actions`),
    method: "POST",
    description: "依据当前已核验材料登记责任。责任未明、非平台责任或资金不足时保留核查，尚不出款。",
    fields: [
      {
        key: "responsibility",
        label: "责任分类",
        type: "select",
        default: row.responsibility || "undetermined",
        required: true,
        options: [
          { value: "undetermined", label: "责任尚未明确" },
          { value: "platform", label: "已核实平台差错" },
          { value: "non_platform", label: "非平台责任，继续人工核定" },
        ],
      },
      {
        key: "fundId",
        label: "平台差错指定来源（可先核查责任后等待资金）",
        type: "select",
        default: row.fundId ? String(row.fundId) : "",
        options: [
          { value: "", label: "尚未指定" },
          ...funds
            .filter((fund) => fund.isActive)
            .map((fund) => ({
              value: String(fund.id),
              label: `${fund.name} · 账内可用 ¥${new Decimal(fund.availableCents).div(100).toFixed(2)}`,
            })),
        ],
      },
      { key: "note", label: "公开责任核查依据", type: "textarea", required: true },
    ],
    build: (values) => ({
      version: row.version,
      action: "assess_responsibility",
      responsibility: values.responsibility,
      fundId: values.responsibility === "platform" && values.fundId ? Number(values.fundId) : null,
      note: values.note,
    }),
  };
}

export function correctionPaymentAction(
  row: ReconciliationCase,
  fund: Pick<ReconciliationFund, "availableCents" | "caseLimitCents">,
): ActionSpec {
  return {
    title: "提出独立补差决定",
    path: adminPath(`reconciliation-cases/${row.id}/payments`),
    method: "POST",
    description: "固定金额并预留指定纠错额度，等待另一名财务复核。原订单与原资金记录保留。",
    fields: [
      { key: "amount", label: "应补差金额（元）", required: true },
      { key: "reason", label: "具体差额核定依据", type: "textarea", required: true },
    ],
    validate: (values) =>
      moneyErrors(values, ["amount"], Math.min(fund.availableCents, fund.caseLimitCents)),
    build: (values) => ({
      version: row.version,
      amountCents: cents(values.amount),
      reason: values.reason,
    }),
  };
}

export interface CorrectionPaymentSummary {
  id: number;
  amountCents: number;
  status: string;
  seniorReview: boolean;
  proposedBy?: number;
  fundLimitCents?: number;
  executionChannel?: string;
  attemptCount?: number;
  failureCount?: number;
  lastError?: string;
  completedAt?: string;
}
export function canReviewCorrectionPayment(
  user: { id?: number; adminRole?: string | null } | undefined | null,
  payment: CorrectionPaymentSummary,
) {
  return (
    !!user?.id &&
    ["finance", "super_admin"].includes(user.adminRole || "") &&
    typeof payment.proposedBy === "number" &&
    user.id !== payment.proposedBy &&
    payment.status === "pending_review" &&
    (!payment.seniorReview || user.adminRole === "super_admin")
  );
}
export function correctionPaymentReviewAction(
  row: ReconciliationCase,
  payment: CorrectionPaymentSummary,
  approve: boolean,
): ActionSpec {
  return {
    title: approve ? "通过独立补差复核" : "退回补差决定",
    path: adminPath(`reconciliation-cases/${row.id}/payments/${payment.id}/review`),
    method: "POST",
    body: { version: row.version, approve },
    description: `固定补差金额 ¥${new Decimal(payment.amountCents).div(100).toFixed(2)}。通过后保留预留、等待实际执行；退回则释放原占用，保留历史。`,
    fields: [
      { key: "reason", label: "独立复核说明（可向当事人展示）", type: "textarea", required: true },
    ],
    successMessage: approve ? "已通过独立复核，等待实际补差" : "已退回并释放原任务占用",
  };
}

export function correctionPaymentStatus(payment: CorrectionPaymentSummary) {
  if (payment.status === "succeeded")
    return payment.completedAt ? "实际补差已完成" : "完成回执待核对";
  if (payment.status === "needs_review") return "补差回执待核对，请财务核查";
  if (payment.status === "ready") return "独立复核已通过，等待实际执行";
  if (payment.status === "manual") return "补差实际入账未完成，已转人工核查";
  return payment.seniorReview ? "等待高级独立复核" : "等待独立财务复核";
}
export function correctionPaymentRetryAction(
  row: ReconciliationCase,
  payment: CorrectionPaymentSummary,
): ActionSpec {
  return {
    title: "恢复原补差任务",
    path: adminPath(`reconciliation-cases/${row.id}/payments/${payment.id}/retry`),
    method: "POST",
    body: { version: row.version },
    description: `原固定金额 ¥${new Decimal(payment.amountCents).div(100).toFixed(2)}，累计尝试 ${payment.attemptCount || 0} 次。核查失败原因后沿用原任务、原金额与原授权恢复。`,
    fields: [{ key: "reason", label: "财务核查与恢复依据", type: "textarea", required: true }],
  };
}

export function ReconciliationFundingActions({
  row,
  fund,
  payment,
  onAction,
}: {
  row: ReconciliationCase;
  fund?: ReconciliationFundSummary;
  payment?: CorrectionPaymentSummary;
  onAction: (spec: ActionSpec) => void;
}) {
  const user = useAuth((state) => state.user);
  const role = user?.adminRole;
  const finance = role === "finance" || role === "super_admin";
  const funds = useDetail<ReconciliationFund[]>("reconciliation-funds", finance);
  return (
    <>
      <h3>责任与指定纠错资金</h3>
      <p>
        {row.responsibility === "platform"
          ? "已核实平台差错"
          : row.responsibility === "non_platform"
            ? "非平台责任，继续人工核定"
            : "责任尚未明确"}{" "}
        · {row.responsibilityValid ? "当前材料核定有效" : "责任依据待核验"}
      </p>
      {row.responsibilityFinding && <p>{row.responsibilityFinding}</p>}
      {fund && (
        <p>
          指定来源 {fund.name} · 账内可用 ¥{new Decimal(fund.availableCents).div(100).toFixed(2)} ·
          单笔授权 ¥{new Decimal(fund.caseLimitCents).div(100).toFixed(2)}
          {!fund.isActive && "（已停止新占用）"}
        </p>
      )}
      {payment && (
        <p>
          补差任务 #{payment.id} · ¥{new Decimal(payment.amountCents).div(100).toFixed(2)} ·{" "}
          {correctionPaymentStatus(payment)}
          {!["succeeded", "needs_review"].includes(payment.status) &&
            "，资金仍占用，以实际回执为准"}
          {payment.lastError && <> · {payment.lastError}</>}
          {payment.status === "succeeded" && payment.completedAt && (
            <> · 实际完成时间 {dateText(payment.completedAt)}</>
          )}
          {payment.status === "manual" && (
            <>
              {" "}
              · 连续失败 {payment.failureCount || 0} 次，累计尝试 {payment.attemptCount || 0} 次
            </>
          )}
          {payment.fundLimitCents != null && (
            <> · 原单笔授权 ¥{new Decimal(payment.fundLimitCents).div(100).toFixed(2)}</>
          )}
        </p>
      )}
      {finance &&
        row.status === "manual" &&
        payment?.status === "manual" &&
        (payment.failureCount || 0) >= 3 && (
          <Button
            variant="outline"
            onClick={() => onAction(correctionPaymentRetryAction(row, payment))}
          >
            恢复原补差任务
          </Button>
        )}
      {payment && canReviewCorrectionPayment(user, payment) && (
        <div className="actions">
          {[true, false].map((approve) => (
            <Button
              key={String(approve)}
              variant="outline"
              onClick={() => onAction(correctionPaymentReviewAction(row, payment, approve))}
            >
              {approve ? "通过独立补差复核" : "退回补差决定"}
            </Button>
          ))}
        </div>
      )}
      {finance && row.status === "verifying" && row.materialsReady && (
        <div className="actions">
          <Button
            variant="outline"
            onClick={() => onAction(responsibilityAction(row, funds.data || []))}
          >
            核定责任与指定资金
          </Button>
          {row.responsibility === "platform" &&
            row.responsibilityValid &&
            fund?.isActive &&
            fund.availableCents > 0 && (
              <Button onClick={() => onAction(correctionPaymentAction(row, fund))}>
                提出独立补差决定
              </Button>
            )}
        </div>
      )}
    </>
  );
}
