"use client";

import Link from "next/link";
import { useI18n } from "@/components/language-provider";

type Option = { id: string; name: string };

export function DashboardFilters({
  period,
  entityId,
  countryCode,
  regionId,
  branchId,
  employeeId,
  categoryId,
  entities,
  countries,
  regions,
  branches,
  employees,
  categories,
  from,
  to,
}: {
  period: string;
  entityId: string;
  countryCode: string;
  regionId: string;
  branchId: string;
  employeeId: string;
  categoryId: string;
  entities: Option[];
  countries: Option[];
  regions: Option[];
  branches: Option[];
  employees: Option[];
  categories: Option[];
  from: string;
  to: string;
}) {
  const { locale } = useI18n();
  const localeTag = locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US";
  const countryNames = new Intl.DisplayNames([localeTag], { type: "region" });

  return (
    <form className="dashboard-filterbar" method="get" action="/dashboard">
      <label>
        Period
        <select name="period" defaultValue={period}>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="month">Month to date</option>
          <option value="quarter">Quarter to date</option>
          <option value="year">Year to date</option>
          <option value="custom">Custom dates</option>
        </select>
      </label>
      <label>
        Company
        <select name="entity" defaultValue={entityId}>
          <option value="">All companies</option>
          {entities.map((entity) => <option value={entity.id} key={entity.id}>{entity.name}</option>)}
        </select>
      </label>
      <label>
        Country
        <select name="country" defaultValue={countryCode}>
          <option value="">All countries</option>
          {countries.map((country) => <option value={country.id} key={country.id}>{countryNames.of(country.id) ?? country.name}</option>)}
        </select>
      </label>
      <label>
        Region
        <select name="region" defaultValue={regionId}>
          <option value="">All regions</option>
          {regions.map((region) => <option value={region.id} key={region.id}>{region.name}</option>)}
        </select>
      </label>
      <label>
        Branch
        <select name="branch" defaultValue={branchId}>
          <option value="">All authorized branches</option>
          {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
        </select>
      </label>
      <label>
        Employee
        <select name="employee" defaultValue={employeeId}>
          <option value="">All employees</option>
          {employees.map((employee) => <option value={employee.id} key={employee.id}>{employee.name}</option>)}
        </select>
      </label>
      <label>
        Product category
        <select name="category" defaultValue={categoryId}>
          <option value="">All categories</option>
          {categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
        </select>
      </label>
      <label>
        From
        <input aria-label="Start date" type="date" name="from" defaultValue={from} />
      </label>
      <label>
        To
        <input aria-label="End date" type="date" name="to" defaultValue={to} />
      </label>
      <div className="dashboard-filter-actions">
        <button className="primary-button action-button" type="submit">Apply filters</button>
        <Link className="text-button" href="/dashboard">Global overview</Link>
      </div>
    </form>
  );
}
