import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { EN } from "@/lib/i18n/messages";
import { LanguageEditor } from "./editor";

export const metadata = { title: "Language" };

export default async function LanguagePage() {
  const ctx = await pageCtx("settings.view");
  const s = await getSettings();
  return <LanguageEditor canEdit={can(ctx.user, "settings.manage")} defaults={EN} initial={{ language: s.locale.language, direction: s.locale.direction ?? "ltr", overrides: s.locale.overrides ?? {} }} />;
}
