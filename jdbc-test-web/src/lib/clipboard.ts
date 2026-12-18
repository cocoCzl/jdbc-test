import i18n from "@/i18n";
import { toast } from "sonner";

export function copyText(value: string, label: string) {
  if (!navigator.clipboard?.writeText) {
    toast.error(i18n.t("ui.clipboardUnavailable"));
    return;
  }
  void navigator.clipboard.writeText(value).then(
    () => toast.success(i18n.t("common.copied", { label })),
    () => toast.error(i18n.t("ui.clipboardUnavailable")),
  );
}
