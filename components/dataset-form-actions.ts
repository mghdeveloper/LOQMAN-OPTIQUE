"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export type DatasetFormResult = { success?: string; error?: string; entryId?: string };
export type DatasetFormAction = (formData: FormData) => Promise<DatasetFormResult>;
export type DatasetFormAfterSuccess = (result: DatasetFormResult, formData: FormData) => Promise<void>;

export function useDatasetFormActions() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  function run(formId: string, action: DatasetFormAction, resetOnSuccess = false, validate = true, afterSuccess?: DatasetFormAfterSuccess) {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement) || (validate && !form.reportValidity())) return;
    const formData = new FormData(form);
    setMessage("");
    startTransition(async () => {
      try {
        const result = await action(formData);
        if (result.error) {
          setFailed(true);
          setMessage(result.error);
          return;
        }
        await afterSuccess?.(result, formData);
        setFailed(false);
        setMessage(result.success ?? "Saved successfully.");
        if (resetOnSuccess) form.reset();
        router.refresh();
      } catch (error) {
        setFailed(true);
        setMessage(error instanceof Error ? error.message : "Could not save this row.");
      }
    });
  }

  return { pending, message, failed, run };
}
