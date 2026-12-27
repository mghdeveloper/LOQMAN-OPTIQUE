"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useI18n } from "@/components/language-provider";

export type SearchableSelectOption = {
  value: string;
  label: string;
  keywords?: string;
  disabled?: boolean;
};

export function SearchableSelect({
  options,
  value: controlledValue,
  defaultValue = "",
  onChange,
  placeholder = "Select an option",
  searchPlaceholder = "Type to search...",
  ariaLabel,
  name,
  required = false,
  disabled = false,
  invalid = false,
  className = "",
}: {
  options: SearchableSelectOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  ariaLabel?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const value = controlledValue ?? uncontrolledValue;
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const generatedId = useId();
  const listId = `${name ?? ariaLabel ?? "select"}-${generatedId}-options`;
  const selected = options.find((option) => option.value === value);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return options.filter((option) =>
      !option.disabled && (!needle || `${option.label} ${option.keywords ?? ""}`.toLocaleLowerCase().includes(needle)),
    ).slice(0, 100);
  }, [options, query]);

  useEffect(() => {
    inputRef.current?.setCustomValidity(required && !value ? t("Choose an option from the list.") : "");
  }, [required, t, value]);

  useEffect(() => {
    const form = rootRef.current?.closest("form");
    if (!form) return;
    function resetSelection() {
      if (controlledValue === undefined) setUncontrolledValue(defaultValue);
      setQuery("");
      setOpen(false);
    }
    form.addEventListener("reset", resetSelection);
    return () => form.removeEventListener("reset", resetSelection);
  }, [controlledValue, defaultValue]);

  useEffect(() => {
    if (!open) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
        setQuery("");
        setActiveIndex(0);
      }
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [open]);

  function close() {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
  }

  function choose(option: SearchableSelectOption) {
    if (controlledValue === undefined) setUncontrolledValue(option.value);
    onChange?.(option.value);
    close();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      close();
      inputRef.current?.blur();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(index + 1, Math.max(filtered.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && open && filtered[activeIndex]) {
      event.preventDefault();
      choose(filtered[activeIndex]);
    }
  }

  return (
    <div ref={rootRef} className={`searchable-select ${className}${invalid ? " has-error" : ""}`} data-open={open || undefined}>
      {name && <input type="hidden" name={name} value={value} disabled={disabled}/>}
      <div className="searchable-select-control">
        <Search className="searchable-select-search-icon" size={15}/>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-required={required}
          aria-invalid={invalid || undefined}
          autoComplete="off"
          disabled={disabled}
          placeholder={t(open ? searchPlaceholder : placeholder)}
          value={open ? query : selected?.label ?? ""}
          onFocus={() => { setOpen(true); setQuery(""); }}
          onBlur={() => window.setTimeout(close, 120)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setOpen(true);
            if (controlledValue === undefined) setUncontrolledValue("");
            onChange?.("");
          }}
          onKeyDown={handleKeyDown}
        />
        <ChevronDown size={15} aria-hidden="true"/>
      </div>
      {open && (
        <div className="searchable-select-menu" id={listId} role="listbox" aria-label={ariaLabel}>
          {filtered.length ? filtered.map((option, index) => (
            <button
              type="button"
              role="option"
              aria-selected={option.value === value}
              key={option.value}
              className={index === activeIndex ? "active" : ""}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
            >
              <span>{option.label}</span>
              {option.value === value && <Check size={14}/>}
            </button>
          )) : <p className="searchable-select-empty">{t("No matching options.")}</p>}
        </div>
      )}
    </div>
  );
}
