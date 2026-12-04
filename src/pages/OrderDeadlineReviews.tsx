import { useState } from "react";
import { Link } from "react-router-dom";
import { adminPath, useList } from "../api/admin";
import { ActionDialog, type ActionSpec } from "../components/feedback/ActionDialog";
import { Button, Card } from "../components/ui";
import { dateText } from "../lib/utils";
import { useAuth } from "../store/auth";

interface DeadlineReview {
  id: number;
  kind: "cancel" | "split" | "appeal";
  caseNo: string;
  orderId: number;
  orderSlotId: number;
  version: number;
  detectedAt: string;
  claimedBy?: number;
  escalatedAt?: string;
}

const kinds = { cancel: "取消", split: "退款", appeal: "申述" };

export function OrderDeadlineReviews() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<ActionSpec | null>(null);
  const queue = useList<DeadlineReview>("order-deadline-reviews", { page, page_size: 20 });
  const user = useAuth((state) => state.user);
  const canAct = user?.adminRole === "finance" || user?.adminRole === "super_admin";

  function review(row: DeadlineReview, decision: "claim" | "restore") {
    setAction({
      title: decision === "claim" ? "领取时限核查" : "复核并恢复时限",
      target: `${kinds[row.kind]}案件 ${row.caseNo} · 班次 #${row.orderSlotId}`,
      description: "恢复时限需要同案的原始状态事件。恢复后继续按原案件处理。",
      method: "POST",
      path: adminPath(`order-deadline-reviews/${row.id}/decision`),
      fields: [{ key: "reason", label: "核查说明", required: true, type: "textarea" }],
      validate: ({ reason }): Record<string, string> =>
        [...reason.trim()].length > 255 ? { reason: "最多 255 个字符" } : {},
      body: { decision, version: row.version },
      onFailure: async () => {
        await queue.refetch();
      },
    });
  }

  return (
    <section aria-label="其他订单时限核查">
      <h2>其他订单时限核查</h2>
      <Button onClick={() => queue.refetch()}>刷新时限核查</Button>
      {queue.isPending && <p>正在加载时限核查事项</p>}
      {queue.isError && <p role="alert">时限核查加载失败</p>}
      {queue.data?.total === 0 && <p>暂无时限核查事项</p>}
      {queue.data?.items.map((row) => (
        <Card key={row.id}>
          <h3>{kinds[row.kind]}案件 {row.caseNo}</h3>
          <p><Link to={`/orders/${row.orderId}`}>订单 #{row.orderId}</Link> · 班次 #{row.orderSlotId}</p>
          <p>发现时间 {dateText(row.detectedAt)} · {row.claimedBy ? `领取人 #${row.claimedBy}` : "待领取"}</p>
          {row.escalatedAt && <p>已升级人工处理，班次继续冻结</p>}
          {canAct && !row.claimedBy && <Button onClick={() => review(row, "claim")}>领取时限核查</Button>}
          {canAct && row.claimedBy === user?.id && <Button onClick={() => review(row, "restore")}>复核并恢复时限</Button>}
        </Card>
      ))}
      {(page > 1 || (queue.data?.total ?? 0) > 20) && (
        <div className="actions">
          <Button disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</Button>
          <Button disabled={page * 20 >= (queue.data?.total ?? 0)} onClick={() => setPage(page + 1)}>下一页</Button>
        </div>
      )}
      {action && <ActionDialog spec={action} onClose={() => { setAction(null); void queue.refetch(); }} />}
    </section>
  );
}
