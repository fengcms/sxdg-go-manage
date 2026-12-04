import { adminPath, useDetail } from "../api/admin";
import type { ActionSpec } from "../components/feedback/ActionDialog";
import { State } from "../components/feedback/State";
import { Button, Card } from "../components/ui";
import { dateText, money } from "../lib/utils";
import { useAuth } from "../store/auth";
import type { ReconciliationCase } from "./ReconciliationCases";
import type { CorrectionPaymentSummary } from "./ReconciliationFunding";
import { ReconciliationMaterialList } from "./ReconciliationHandling";

export interface AlternativeChannel {
  id: number;
  amountCents: number;
  description: string;
  confirmationProofUrls: string[];
  reason: string;
  proposedBy: number;
  seniorReview: boolean;
  status: string;
  createdAt: string;
  reviewedAt?: string;
  reviewReason?: string;
}
export interface AlternativeReceipt {
  id: number;
  alternativeId: number;
  receiptReference: string;
  amountCents: number;
  successAt: string;
  proofUrls: string[];
  reason: string;
  submittedBy: number;
  status: string;
  createdAt: string;
  reviewReason?: string;
}
export interface AlternativeData {
  version: number;
  canSwitch: boolean;
  alternatives: AlternativeChannel[];
  receipts: AlternativeReceipt[];
}

export function canReviewAlternative(
  user: { id: number; adminRole: string | null } | null,
  proposedBy: number,
  senior: boolean,
) {
  return (
    !!user &&
    user.id !== proposedBy &&
    (user.adminRole === "finance" || user.adminRole === "super_admin") &&
    (!senior || user.adminRole === "super_admin")
  );
}

export function alternativeAction(
  row: ReconciliationCase,
  payment: CorrectionPaymentSummary,
  action: "handoff" | "propose" | "review" | "record_receipt" | "review_receipt",
  target: { alternativeId?: number; receiptId?: number; approve?: boolean } = {},
): ActionSpec {
  const receipt = action === "record_receipt";
  const proof = receipt || action === "propose" || action === "handoff";
  const title = {
    handoff: "核实原路受限并转财务",
    propose: "确认替代收款渠道",
    review: target.approve ? "授权替代渠道" : "退回替代渠道",
    record_receipt: "登记实际转账凭证",
    review_receipt: target.approve ? "核验实际到账" : "退回转账凭证",
  }[action];
  return {
    title,
    path: adminPath(`reconciliation-cases/${row.id}/payments/${payment.id}/alternative`),
    method: "POST",
    description: receipt
      ? `仅登记已实际执行的 ${money(payment.amountCents / 100)} 转账及到账证明，不再次转账。原凭证待另一人核验后才结案。`
      : action === "propose"
        ? "核实原雇主本人收款身份及其同意的渠道，填写脱敏信息并上传确认材料。原金额与指定资金来源保持，待另一人授权后财务办理。"
        : action === "review_receipt" && target.approve
          ? "请独立核对指定资金实际支出、原雇主本人收款、固定金额、真实流水和到账时间。通过后记独立支出并结案。"
          : "保留原金额和资金占用。原路结果未知或处理中时不能直接换渠道；授权不等于已转账或到账。",
    fields: [
      ...(action === "propose"
        ? [{ key: "description", label: "渠道及脱敏收款信息（最多80字）", required: true }]
        : []),
      ...(receipt
        ? [
            { key: "receiptReference", label: "实际转账流水号", required: true },
            {
              key: "successAt",
              label: "凭证中的实际到账时间",
              type: "datetime-local" as const,
              required: true,
            },
          ]
        : []),
      ...(proof
        ? [
            {
              key: "proof",
              label: receipt ? "实际转账及到账证明" : "本人收款身份、渠道确认或原路受限材料",
              type: "image" as const,
              uploadBiz: "checkin",
              required: true,
            },
          ]
        : []),
      {
        key: "note",
        label: "核查依据（说明可向本案当事人展示）",
        type: "textarea",
        required: true,
      },
    ],
    validate: (values) => {
      const errors: Record<string, string> = {};
      if (action === "propose" && Array.from(values.description || "").length > 80)
        errors.description = "最多80字，请填写脱敏信息";
      if (
        receipt &&
        (!Number.isFinite(Date.parse(values.successAt)) ||
          Date.parse(values.successAt) > Date.now())
      )
        errors.successAt = "请选择凭证中真实、非未来的到账时间";
      return errors;
    },
    build: (values) => ({
      version: row.version,
      action,
      ...target,
      note: values.note,
      ...(action === "propose" ? { description: values.description } : {}),
      ...(proof ? { proofUrls: [values.proof] } : {}),
      ...(receipt
        ? {
            receiptReference: values.receiptReference,
            amountCents: payment.amountCents,
            successAt: new Date(values.successAt).toISOString(),
          }
        : {}),
    }),
    successMessage:
      action === "review_receipt" && target.approve
        ? "已核验实际到账并完成独立结案"
        : "已保存财务办理，资金占用保持",
  };
}

const channelStatuses: Record<string, string> = {
  pending_review: "等待另一人独立授权",
  authorized: "已授权，等待财务实际办理及到账核验",
  rejected: "已退回，保留原确认记录",
  succeeded: "实际到账已核验",
};

export function ReconciliationAlternative({
  row,
  payment,
  onAction,
}: {
  row: ReconciliationCase;
  payment: CorrectionPaymentSummary;
  onAction: (action: ActionSpec) => void;
}) {
  const user = useAuth((state) => state.user);
  const finance = user?.adminRole === "finance" || user?.adminRole === "super_admin";
  const result = useDetail<AlternativeData>(
    `reconciliation-cases/${row.id}/payments/${payment.id}/alternative`,
    finance && row.beneficiaryRole === "employer",
  );
  if (!finance || row.beneficiaryRole !== "employer") return null;
  const data = result.data;
  const current = data?.alternatives
    .slice()
    .reverse()
    .find((item) => item.status !== "rejected");
  const currentReceipts = data?.receipts.filter((item) => item.alternativeId === current?.id) || [];
  const pendingReceipt = currentReceipts.find((item) => item.status === "pending_review");
  const currentRow = { ...row, version: data?.version ?? row.version };
  return (
    <Card>
      <h3>原路受限后的财务办理</h3>
      <State loading={result.isLoading} error={result.error} retry={() => void result.refetch()}>
        {data && (
          <>
            {!data.canSwitch && (
              <p>原路仍有未核清的出款结果，请先核实原退款。当前不能直接切换或另行付款。</p>
            )}
            <div className="actions">
              {data.canSwitch && !current && row.status === "ready" && (
                <Button
                  variant="outline"
                  onClick={() => onAction(alternativeAction(currentRow, payment, "handoff"))}
                >
                  核实原路受限并转财务
                </Button>
              )}
              {data.canSwitch && !current && row.status === "manual" && (
                <Button onClick={() => onAction(alternativeAction(currentRow, payment, "propose"))}>
                  确认替代收款渠道
                </Button>
              )}
            </div>
            {data.alternatives.map((channel) => (
              <div key={channel.id}>
                <h4>
                  渠道 #{channel.id} · {channelStatuses[channel.status] || "状态待核实"}
                </h4>
                <p>
                  {channel.description} · 固定金额 {money(channel.amountCents / 100)} ·{" "}
                  {channel.reason}
                </p>
                {channel.reviewReason && <p>独立复核：{channel.reviewReason}</p>}
                <ReconciliationMaterialList
                  materials={[
                    {
                      id: channel.id,
                      note: "原收款身份与渠道确认材料",
                      imageUrls: channel.confirmationProofUrls,
                      createdAt: channel.createdAt,
                    },
                  ]}
                />
                {channel.status === "pending_review" &&
                  row.status === "manual" &&
                  canReviewAlternative(user, channel.proposedBy, channel.seniorReview) && (
                    <div className="actions">
                      {data.canSwitch && (
                        <Button
                          onClick={() =>
                            onAction(
                              alternativeAction(currentRow, payment, "review", {
                                alternativeId: channel.id,
                                approve: true,
                              }),
                            )
                          }
                        >
                          授权替代渠道
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        onClick={() =>
                          onAction(
                            alternativeAction(currentRow, payment, "review", {
                              alternativeId: channel.id,
                              approve: false,
                            }),
                          )
                        }
                      >
                        退回替代渠道
                      </Button>
                    </div>
                  )}
              </div>
            ))}
            {current?.status === "authorized" && row.status === "manual" && (
              <>
                <p>
                  渠道已授权。请财务通过已确认渠道实际办理，并核对指定来源与本人收款。系统登记不会自动发起转账。
                </p>
                {data.canSwitch && !pendingReceipt && (
                  <>
                    {currentReceipts.some((item) => item.status === "rejected") && (
                      <p>请补交已有转账的完整证明，避免重复转账。</p>
                    )}
                    <Button
                      variant="outline"
                      onClick={() =>
                        onAction(
                          alternativeAction(currentRow, payment, "record_receipt", {
                            alternativeId: current.id,
                          }),
                        )
                      }
                    >
                      登记实际转账凭证
                    </Button>
                  </>
                )}
              </>
            )}
            {data.receipts.map((receipt) => (
              <div key={receipt.id}>
                <h4>
                  实际转账凭证 #{receipt.id} ·{" "}
                  {receipt.status === "verified"
                    ? "实际到账已核验"
                    : receipt.status === "rejected"
                      ? "凭证已退回"
                      : "等待另一人核验到账"}
                </h4>
                <p>
                  实际流水 {receipt.receiptReference} · {money(receipt.amountCents / 100)} ·
                  凭证到账时间 {dateText(receipt.successAt)}
                </p>
                {receipt.reviewReason && <p>核验说明：{receipt.reviewReason}</p>}
                <ReconciliationMaterialList
                  materials={[
                    {
                      id: receipt.id,
                      note: receipt.reason,
                      imageUrls: receipt.proofUrls,
                      createdAt: receipt.createdAt,
                    },
                  ]}
                />
                {current &&
                  receipt.alternativeId === current.id &&
                  receipt.status === "pending_review" &&
                  row.status === "manual" &&
                  canReviewAlternative(user, receipt.submittedBy, current.seniorReview) && (
                    <div className="actions">
                      {data.canSwitch && (
                        <Button
                          onClick={() =>
                            onAction(
                              alternativeAction(currentRow, payment, "review_receipt", {
                                alternativeId: current.id,
                                receiptId: receipt.id,
                                approve: true,
                              }),
                            )
                          }
                        >
                          核验实际到账
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        onClick={() =>
                          onAction(
                            alternativeAction(currentRow, payment, "review_receipt", {
                              alternativeId: current.id,
                              receiptId: receipt.id,
                              approve: false,
                            }),
                          )
                        }
                      >
                        退回转账凭证
                      </Button>
                    </div>
                  )}
              </div>
            ))}
          </>
        )}
      </State>
    </Card>
  );
}
