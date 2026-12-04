import { useState } from "react";
import { Link } from "react-router-dom";
import { adminPath, useList } from "../api/admin";
import { ActionDialog, type ActionSpec } from "../components/feedback/ActionDialog";
import { Button, Card } from "../components/ui";
import { dateText } from "../lib/utils";
import { useAuth } from "../store/auth";
import { OrderDeadlineReviews } from "./OrderDeadlineReviews";

interface Evidence {
  id: number;
  submitted_by: number;
  remark: string;
  created_at: string;
  image_urls: string[];
}

interface Snapshot {
  request: { party: number; reason: string; reasonCode: string; openedAt: string };
  shift?: { slot_date?: string; time_start?: string; time_end?: string };
  checkins: {
    id: number;
    checkin_type: string;
    created_at: string;
    in_range: boolean;
    remark?: string;
    image_urls?: string[];
  }[];
  makeup?: { received_at: string; remark?: string; image_urls?: string[] } | null;
  delivery?: { submitted_at?: string; description?: string; image_urls?: string[] } | null;
  evidence: Evidence[];
}

interface Review {
  id: number;
  orderId: number;
  orderSlotId: number;
  reason: string;
  version: number;
  evidenceDeadline?: string;
  evidenceVersion?: number;
  evidenceSnapshot?: Snapshot;
  canFreezeEvidence: boolean;
  evidenceCount: number;
  dataException?: boolean;
  deadlineClaimedBy?: number;
  seniorReview?: boolean;
}

const labels = {
  freeze_evidence: "冻结证据快照",
  approve: "支持继续补做",
  reject: "驳回补做申请",
  claim_deadline: "领取时限核查",
  restore_deadline: "复核并恢复时限",
};

function Attachments({ urls = [] }: { urls?: string[] }) {
  return [...new Set(urls)]
    .filter((url) => /^\/uploads\/checkin\/[\w./-]+$/.test(url) && !url.split("/").includes(".."))
    .map((url, index) => (
      <a key={url} href={url} target="_blank" rel="noreferrer">
        凭证 {index + 1}{" "}
      </a>
    ));
}

function FrozenEvidence({ value }: { value: Snapshot }) {
  return (
    <div>
      <h3>冻结证据</h3>
      <p>
        申请人 #{value.request.party} · {dateText(value.request.openedAt)}
      </p>
      <p>{value.request.reason}</p>
      {value.shift && (
        <p>
          原班次 {value.shift.slot_date?.slice(0, 10)} {value.shift.time_start}–
          {value.shift.time_end}
        </p>
      )}
      <h4>打卡与交付记录</h4>
      {value.checkins.map((entry) => (
        <p key={entry.id}>
          {entry.checkin_type === "start"
            ? "上班打卡"
            : entry.checkin_type === "end"
              ? "下班打卡"
              : "上报"}
          {" · "}
          {dateText(entry.created_at)} · {entry.in_range ? "围栏内" : "围栏外"} {entry.remark}
          <Attachments urls={entry.image_urls} />
        </p>
      ))}
      {value.makeup && (
        <p>
          补卡 · {dateText(value.makeup.received_at)} {value.makeup.remark}
          <Attachments urls={value.makeup.image_urls} />
        </p>
      )}
      {value.delivery?.submitted_at && (
        <p>
          线上交付 · {dateText(value.delivery.submitted_at)} {value.delivery.description}
          <Attachments urls={value.delivery.image_urls} />
        </p>
      )}
      {!value.checkins.length && !value.makeup && !value.delivery?.submitted_at && (
        <p>暂无履约记录</p>
      )}
      <h4>双方补证</h4>
      {value.evidence.length === 0 && <p>补证期内双方均未追加凭证</p>}
      {value.evidence.map((entry) => (
        <p key={entry.id}>
          用户 #{entry.submitted_by} · {dateText(entry.created_at)} {entry.remark}
          <Attachments urls={entry.image_urls} />
        </p>
      ))}
    </div>
  );
}

export default function ReworkReviews() {
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<number>();
  const [action, setAction] = useState<ActionSpec | null>(null);
  const queue = useList<Review>("rework-reviews", { page, page_size: 20 });
  const role = useAuth((state) => state.user?.adminRole);
  const userId = useAuth((state) => state.user?.id);
  const canDecide = role === "finance" || role === "super_admin";
  function decide(row: Review, decision: keyof typeof labels) {
    setAction({
      title: labels[decision],
      target: `案件 #${row.id} · 班次 #${row.orderSlotId}`,
      description: decision === "claim_deadline" || decision === "restore_deadline"
        ? "核对同案平台介入记录。恢复时限后仍按原案件处理。"
        :
        decision === "freeze_evidence"
          ? "冻结后的证据将用于本次裁定。"
          : `本次裁定依据证据版本 ${row.evidenceVersion}，仅处理补做流程。`,
      method: "POST",
      path: adminPath(`rework-reviews/${row.id}/decision`),
      fields: [
        {
          key: "reason",
          label: decision === "freeze_evidence" ? "冻结说明" : "裁定依据",
          required: true,
          type: "textarea",
        },
      ],
      validate: ({ reason }): Record<string, string> =>
        [...reason.trim()].length > 255 ? { reason: "最多 255 个字符" } : {},
      body: {
        decision,
        version: row.version,
        ...(decision !== "freeze_evidence" && { evidenceVersion: row.evidenceVersion }),
      },
      onFailure: async () => {
        await queue.refetch();
      },
    });
  }

  return (
    <section>
      <h1>补做审核</h1>
      <Button onClick={() => queue.refetch()}>刷新案件</Button>
      {queue.isPending && <p>正在加载案件</p>}
      {queue.isError && <p role="alert">案件加载失败</p>}
      {queue.data?.total === 0 && <p>暂无待审核补做案件</p>}
      {queue.data?.items?.map((row) => (
        <Card key={row.id}>
          <h2>补做案件 #{row.id}</h2>
          <p>
            <Link to={`/orders/${row.orderId}`}>订单 #{row.orderId}</Link> · 班次 #{row.orderSlotId}
          </p>
          <p>{row.reason}</p>
          <p>
            补证截止 {dateText(row.evidenceDeadline)} · 已收 {row.evidenceCount} 条补证
          </p>
          <p>
            {row.dataException ? (row.deadlineClaimedBy ? "时限异常 · 已领取核查" : "时限异常 · 待领取核查")
              : row.evidenceVersion
              ? `已冻结证据 · 版本 ${row.evidenceVersion}`
              : row.canFreezeEvidence
                ? "补证已截止 · 待冻结证据"
                : row.evidenceDeadline
                  ? "等待补证"
                  : "缺少补证期限 · 待核查"}
          </p>
          {row.seniorReview && <p>已升级人工处理，班次继续冻结</p>}
          <div className="actions">
            {row.evidenceSnapshot && (
              <Button
                variant="ghost"
                aria-expanded={expanded === row.id}
                onClick={() => setExpanded(expanded === row.id ? undefined : row.id)}
              >
                {expanded === row.id ? "收起证据快照" : "查看证据快照"}
              </Button>
            )}
            {canDecide && row.canFreezeEvidence && (
              <Button onClick={() => decide(row, "freeze_evidence")}>冻结证据快照</Button>
            )}
            {canDecide && row.dataException && !row.deadlineClaimedBy &&
              <Button onClick={() => decide(row, "claim_deadline")}>领取时限核查</Button>}
            {canDecide && row.dataException && row.deadlineClaimedBy === userId &&
              <Button onClick={() => decide(row, "restore_deadline")}>复核并恢复时限</Button>}
            {canDecide && !row.dataException && row.evidenceVersion && row.evidenceSnapshot && (
              <>
                <Button onClick={() => decide(row, "approve")}>支持继续补做</Button>
                <Button variant="ghost" onClick={() => decide(row, "reject")}>
                  驳回补做申请
                </Button>
              </>
            )}
          </div>
          {expanded === row.id && row.evidenceSnapshot && (
            <FrozenEvidence value={row.evidenceSnapshot} />
          )}
        </Card>
      ))}
      <div className="actions">
        <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
          上一页
        </Button>
        <Button disabled={page * 20 >= (queue.data?.total ?? 0)} onClick={() => setPage(page + 1)}>
          下一页
        </Button>
      </div>
      {action && <ActionDialog spec={action} onClose={() => setAction(null)} />}
      <OrderDeadlineReviews />
    </section>
  );
}
