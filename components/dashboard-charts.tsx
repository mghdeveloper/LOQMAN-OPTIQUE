"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useI18n } from "@/components/language-provider";

type ChartPoint = { name: string; value: number };
type ChartFormat = { currency?: string; valueKind?: "money" | "count" };

function formatNumber(value: unknown, locale: string, currency?: string) {
  const number = Number(value);
  return new Intl.NumberFormat(locale, currency
    ? { style: "currency", currency, maximumFractionDigits: 0 }
    : { maximumFractionDigits: 0 }).format(Number.isFinite(number) ? number : 0);
}

export function RevenueChart({ data, currency }: { data: ChartPoint[]; currency: string }) {
  const { locale, t } = useI18n();
  const localeTag = locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US";
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
        <defs><linearGradient id="revenue" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#1d67b3" stopOpacity={0.28}/><stop offset="95%" stopColor="#1d67b3" stopOpacity={0}/></linearGradient></defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1f5"/>
        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize:11, fill:"#8495a4"}} tickMargin={10}/>
        <YAxis axisLine={false} tickLine={false} tick={{fontSize:10, fill:"#8495a4"}} tickFormatter={(value: number) => formatNumber(value, localeTag, currency)} width={78}/>
        <Tooltip formatter={(value) => [formatNumber(value, localeTag, currency), t("Sales")]} labelFormatter={(label) => t(String(label))}/>
        <Area type="monotone" dataKey="value" stroke="#1d67b3" strokeWidth={2.5} fill="url(#revenue)" isAnimationActive={false}/>
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function BranchChart({ data, currency, valueKind = "count" }: { data: ChartPoint[] } & ChartFormat) {
  const { locale, t } = useI18n();
  const localeTag = locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US";
  const formatValue = (value: unknown) => formatNumber(value, localeTag, valueKind === "money" ? currency : undefined);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 4 }}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#edf1f5"/>
        <XAxis type="number" axisLine={false} tickLine={false} tick={{fontSize:10, fill:"#8495a4"}} tickFormatter={formatValue} tickMargin={8}/>
        <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} width={128} interval={0} tickMargin={8} tick={{fontSize:11, fill:"#61778a"}} tickFormatter={(value: string) => {
          const label = t(value);
          return label.length > 18 ? `${label.slice(0, 17)}…` : label;
        }}/>
        <Tooltip formatter={(value) => [formatValue(value), t("Total")]} labelFormatter={(label) => t(String(label))} cursor={{ fill: "#f4f8fb" }}/>
        <Bar dataKey="value" fill="#24a7a0" radius={[0,5,5,0]} barSize={19} maxBarSize={24} isAnimationActive={false}/>
      </BarChart>
    </ResponsiveContainer>
  );
}
