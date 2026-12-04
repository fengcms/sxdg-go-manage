import { useState } from "react";
import { adminPath, useList } from "../api/admin";
import type { ActionSpec } from "../components/feedback/ActionDialog";
import { State } from "../components/feedback/State";
import { Button, Card } from "../components/ui";
import { dateText, money } from "../lib/utils";
import { useAuth } from "../store/auth";
import type { ReconciliationCase } from "./ReconciliationCases";
import type { CorrectionPaymentSummary } from "./ReconciliationFunding";

export interface RecoveryRecord {
  id: number;
  paymentId: number;
  amountCents: number;
  actorId: number;
  reference: string;
  note: string;
  createdAt: string;
}

export function recoveryRegistrationAction(row: ReconciliationCase): ActionSpec {
  const requestKey = crypto.randomUUID();
  return {
    title: "登记外部追偿事项",
    path: adminPath(`reconciliation-cases/${row.id}/recovery-records`),
    method: "POST",
    description: "关联外部追偿单号并保存脱敏说明。登记不表示已追回或收到款项。",
    fields: [
      { key: "reference", label: "外部追偿单号", required: true },
      { key: "note", label: "登记说明（脱敏）", type: "textarea", required: true },
    ],
    validate: (values) => ({
      ...(values.reference.trim().length > 64 ? { reference: "外部单号最多64字符" } : {}),
      ...(values.note.trim().length > 255 ? { note: "登记说明最多255字符" } : {}),
    }),
    build: (values) => ({
      version: row.version,
      requestKey,
      reference: values.reference.trim(),
      note: values.note.trim(),
    }),
    successMessage: "追偿事项已登记，尚不表示收款",
  };
}

export function ReconciliationRecovery({
  row,
  payment,
  onAction,
}: {
  row: ReconciliationCase;
  payment?: CorrectionPaymentSummary;
  onAction: (action: ActionSpec) => void;
}) {
  const role = useAuth((state) => state.user?.adminRole);
  const financial = role === "finance" || role === "super_admin";
  const [page, setPage] = useState(1);
  const records = useList<RecoveryRecord>(
    `reconciliation-cases/${row.id}/recovery-records`,
    { page, page_size: 20 },
    financial,
  );
  if (!financial) return null;
  const canRegister =
    row.status === "resolved" && payment?.status === "succeeded" && !!payment.completedAt;
  return (
    <Card>
      <h3>外部追偿登记</h3>
      <p>登记用于追踪外部事项，不表示已收款。追回资金实际到账后，仍须通过指定资金到账凭证核准。</p>
      {canRegister && (
        <Button onClick={() => onAction(recoveryRegistrationAction(row))}>登记外部追偿事项</Button>
      )}
      <State loading={records.isLoading} error={records.error} retry={() => void records.refetch()}>
        {records.data?.items.map((item) => (
          <div key={item.id}>
            <h4>{item.reference}</h4>
            <p>
              关联补差任务 #{item.paymentId} · 原垫付金额 {money(item.amountCents / 100)}
            </p>
            <p>{item.note}</p>
            <p>
              登记人 #{item.actorId} · {dateText(item.createdAt)}
            </p>
          </div>
        ))}
        {records.data && !records.data.total && <p>暂无外部追偿登记</p>}
        {records.data && records.data.total > 20 && (
          <div>
            <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>
              上一页
            </Button>
            <span>第 {page} 页</span>
            <Button
              variant="outline"
              disabled={page * 20 >= records.data.total}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </Button>
          </div>
        )}
      </State>
    </Card>
  );
}
