"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type ChartPoint = { name: string; value: number };

export function RevenueChart({ data }: { data: ChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data}>
        <defs><linearGradient id="revenue" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#1d67b3" stopOpacity={0.28}/><stop offset="95%" stopColor="#1d67b3" stopOpacity={0}/></linearGradient></defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1f5"/>
        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize:11, fill:"#8495a4"}}/>
        <YAxis axisLine={false} tickLine={false} tick={{fontSize:11, fill:"#8495a4"}}/>
        <Tooltip />
        <Area type="monotone" dataKey="value" stroke="#1d67b3" strokeWidth={2.5} fill="url(#revenue)" isAnimationActive={false}/>
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function BranchChart({ data }: { data: ChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical">
        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#edf1f5"/>
        <XAxis type="number" axisLine={false} tickLine={false} tick={{fontSize:10, fill:"#8495a4"}}/>
        <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} width={72} tick={{fontSize:10, fill:"#8495a4"}}/>
        <Tooltip />
        <Bar dataKey="value" fill="#24a7a0" radius={[0,5,5,0]} barSize={16} isAnimationActive={false}/>
      </BarChart>
    </ResponsiveContainer>
  );
}
