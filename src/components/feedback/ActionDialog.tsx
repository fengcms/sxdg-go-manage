import { useBlocker } from "react-router-dom";
import { TemplatePreview } from "../form/TemplatePreview";
import { UploadInput } from "../form/UploadInput";
// 写操作先校验再二次确认，失败保留输入，完成后刷新服务端状态。

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { queryClient } from "../../lib/queryClient";
import { request } from "../../lib/request/core";
import { FormField } from "../form/FormField";
import { Button, Input, Modal, Select, Textarea } from "../ui";
export interface FieldSpec {
  key: string;
  label: string;
  type?:
    | "text"
    | "number"
    | "textarea"
    | "select"
    | "checkbox"
    | "datetime-local"
    | "image"
    | "json"
    | "multi";
  options?: { value: string; label: string }[];
  description?: string;
  uploadBiz?: string;
  default?: string;
  required?: boolean;
}
export interface ActionSpec {
  title: string;
  target?: string;
  danger?: boolean;
  path: string;
  method?: string;
  description?: string;
  fields?: FieldSpec[];
  body?: Record<string, unknown>;
  validate?: (values: Record<string, string>) => Record<string, string>;
  build?: (values: Record<string, string>) => Record<string, unknown>;
  after?: () => void;
  successMessage?: string;
  onResult?: (result: unknown) => void;
  onFailure?: (error: unknown) => Promise<void>;
}
export function ActionDialog({ spec, onClose }: { spec: ActionSpec; onClose: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [discard, setDiscard] = useState(false);
  const fields = spec.fields || [];
  const dangerous = spec.danger ?? /^(封禁|拒绝|删除|关闭|下架|取消)/.test(spec.title);
  const wide = fields.some((f) => ["json", "multi", "image"].includes(f.type || ""));
  const shape: Record<string, z.ZodString> = {};
  for (const f of fields)
    shape[f.key] = f.required ? z.string().trim().min(1, "此项必填") : z.string();
  const {
    register,
    handleSubmit,
    getValues,
    watch,
    setValue,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Record<string, string>>({
    resolver: zodResolver(z.object(shape)),
    defaultValues: Object.fromEntries(fields.map((f) => [f.key, f.default ?? ""])),
  });
  const blocker = useBlocker(isDirty && !isSubmitting);
  const payer = watch("payer");
  useEffect(() => {
    if (payer && payer !== "split") setValue("percent", "");
  }, [payer, setValue]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);
  const close = () => {
    if (isSubmitting) return;
    if (isDirty) setDiscard(true);
    else onClose();
  };
  return (
    <>
      <Modal
        title={confirm ? `确认${spec.title}` : spec.title}
        size={wide ? "wide" : fields.length <= 1 ? "small" : "standard"}
        open
        onClose={close}
      >
        {spec.target && (
          <div className="action-target">
            <span className="hint">操作对象</span>
            <strong>{spec.target}</strong>
          </div>
        )}
        {spec.description && <p className="notice">{spec.description}</p>}
        {confirm && (
          <p className={dangerous ? "danger-notice" : "notice"}>
            {dangerous
              ? "请确认操作对象及影响，此操作会改变当前业务状态。"
              : "请核对以下内容后执行，操作会记录审计日志。"}
          </p>
        )}
        <form
          onSubmit={handleSubmit(async (values) => {
            const invalid = spec.validate?.(values) || {};
            for (const [k, message] of Object.entries(invalid)) setError(k, { message });
            if (Object.keys(invalid).length) return;
            if (!confirm) {
              setConfirm(true);
              return;
            }
            try {
              const result = await request(spec.path, {
                method: spec.method || "PUT",
                body:
                  spec.method === "DELETE"
                    ? undefined
                    : spec.build
                      ? spec.build(values)
                      : { ...spec.body, ...values },
              });
              await queryClient.invalidateQueries({ queryKey: ["resource"] });
              toast.success(spec.successMessage || "操作成功");
              spec.onResult?.(result);
              spec.after?.();
              onClose();
            } catch (e) {
              await spec.onFailure?.(e);
              setError("root", { message: e instanceof Error ? e.message : "操作失败" });
              setConfirm(false);
            }
          })}
        >
          {confirm ? (
            <dl className="detail-grid">
              {fields.map((f) => (
                <div key={f.key}>
                  <dt>{f.label}</dt>
                  <dd>
                    {f.type === "select"
                      ? f.options?.find((o) => o.value === getValues(f.key))?.label ||
                        getValues(f.key)
                      : getValues(f.key) || "—"}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            fields.map((f) => (
              <FormField
                key={f.key}
                id={`action-${f.key}`}
                label={f.label}
                description={f.description}
                error={errors[f.key]?.message}
              >
                <ActionInput
                  field={{ ...f, default: getValues(f.key) }}
                  register={register}
                  setValue={setValue}
                  disabled={f.key === "percent" && payer !== "split"}
                />
              </FormField>
            ))
          )}
          {errors.root && (
            <p role="alert" className="error">
              {errors.root.message}
            </p>
          )}
          <div className="form-actions">
            <Button
              variant="ghost"
              onClick={() => (confirm ? setConfirm(false) : close())}
              disabled={isSubmitting}
            >
              {confirm ? "返回修改" : "取消"}
            </Button>
            <Button
              type="submit"
              variant={dangerous && confirm ? "danger" : "default"}
              disabled={isSubmitting}
            >
              {isSubmitting ? "处理中…" : confirm ? "确认执行" : "核对操作"}
            </Button>
          </div>
        </form>
      </Modal>
      <Modal
        title="离开并放弃修改？"
        size="small"
        open={blocker.state === "blocked"}
        onClose={() => blocker.state === "blocked" && blocker.reset()}
      >
        <p>当前表单尚未保存。</p>
        <div className="form-actions">
          <Button variant="ghost" onClick={() => blocker.state === "blocked" && blocker.reset()}>
            继续编辑
          </Button>
          <Button variant="danger" onClick={() => blocker.state === "blocked" && blocker.proceed()}>
            离开页面
          </Button>
        </div>
      </Modal>
      <Modal
        size="small"
        title="放弃未保存的修改？"
        open={discard}
        onClose={() => setDiscard(false)}
      >
        <p>关闭后本次输入不会保存。</p>
        <div className="form-actions">
          <Button variant="ghost" onClick={() => setDiscard(false)}>
            继续编辑
          </Button>
          <Button variant="danger" onClick={onClose}>
            放弃修改
          </Button>
        </div>
      </Modal>
    </>
  );
}
function ActionInput({
  field: f,
  register,
  setValue,
  disabled,
}: {
  field: FieldSpec;
  register: ReturnType<typeof useForm<Record<string, string>>>["register"];
  setValue: ReturnType<typeof useForm<Record<string, string>>>["setValue"];
  disabled: boolean;
}) {
  const [current, setCurrent] = useState(f.default || "");
  const update = (value: string) => {
    setCurrent(value);
    setValue(f.key, value, { shouldDirty: true, shouldValidate: true });
  };
  if (f.type === "image")
    return (
      <UploadInput
        id={`action-${f.key}`}
        value={current}
        onChange={update}
        biz={f.uploadBiz ?? (f.key === "iconUrl" ? "category" : "banner")}
      />
    );
  if (f.type === "multi")
    return (
      <Select
        id={`action-${f.key}`}
        multiple
        value={current.split(",").filter(Boolean)}
        onChange={(e) =>
          update(
            Array.from(e.target.selectedOptions)
              .map((o) => o.value)
              .join(","),
          )
        }
      >
        {f.options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    );
  if (f.type === "json")
    return (
      <div className="template-editor-grid">
        <Textarea
          className="code-editor"
          id={`action-${f.key}`}
          rows={12}
          value={current}
          onChange={(e) => update(e.target.value)}
        />
        <TemplatePreview raw={current} />
      </div>
    );
  const props = { id: `action-${f.key}`, ...register(f.key), disabled };
  if (f.type === "textarea") return <Textarea {...props} />;
  if (f.type === "select")
    return (
      <Select {...props}>
        {!f.required && <option value="">请选择</option>}
        {f.options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    );
  return (
    <Input
      type={f.type === "number" ? "text" : f.type || "text"}
      inputMode={f.type === "number" ? "numeric" : undefined}
      {...props}
    />
  );
}
