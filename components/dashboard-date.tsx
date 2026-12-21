"use client";

import { useI18n } from "@/components/language-provider";

export function DashboardDate({ value }: { value: string }) {
  const { locale } = useI18n();
  const localeTag = locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US";
  return <>{new Intl.DateTimeFormat(localeTag, { dateStyle: "full" }).format(new Date(value))}</>;
}
