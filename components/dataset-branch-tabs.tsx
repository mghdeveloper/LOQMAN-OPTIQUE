"use client";

import { useCallback, useMemo, useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import { LocalizedText, useI18n } from "@/components/language-provider";

type BranchTab = { id: string; name: string; code: string; content: ReactNode };
const storageUnavailable = "__loqman_dataset_tab_order_unavailable__";
const orderChangedEvent = "loqman-dataset-tab-order-changed";

export function DatasetBranchTabs({ branches, storageKey }: { branches: BranchTab[]; storageKey: string }) {
  const { t } = useI18n();
  const subscribe = useCallback((onStoreChange: () => void) => {
    window.addEventListener("storage", onStoreChange);
    window.addEventListener(orderChangedEvent, onStoreChange);
    return () => {
      window.removeEventListener("storage", onStoreChange);
      window.removeEventListener(orderChangedEvent, onStoreChange);
    };
  }, []);
  const getSnapshot = useCallback(() => {
    try {
      return window.localStorage.getItem(storageKey) ?? "";
    } catch (error) {
      if (error instanceof DOMException) return storageUnavailable;
      throw error;
    }
  }, [storageKey]);
  const getServerSnapshot = useCallback(() => "", []);
  const storedOrder = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const restoredOrder = useMemo(() => {
    const defaultOrder = branches.map((branch) => branch.id);
    if (storedOrder === storageUnavailable) return { order: defaultOrder, failed: true };
    if (!storedOrder) return { order: defaultOrder, failed: false };
    try {
      const savedOrder: unknown = JSON.parse(storedOrder);
      if (!Array.isArray(savedOrder) || !savedOrder.every((id): id is string => typeof id === "string")) {
        return { order: defaultOrder, failed: true };
      }
      const currentIds = new Set(defaultOrder);
      const savedBranchIds = savedOrder.filter((id) => currentIds.has(id));
      return {
        order: [...savedBranchIds, ...defaultOrder.filter((id) => !savedBranchIds.includes(id))],
        failed: false,
      };
    } catch (error) {
      if (error instanceof SyntaxError) return { order: defaultOrder, failed: true };
      throw error;
    }
  }, [branches, storedOrder]);
  const order = restoredOrder.order;
  const [activeBranchId, setActiveBranchId] = useState(branches[0]?.id ?? "");
  const [draggedBranchId, setDraggedBranchId] = useState<string | null>(null);
  const [writeError, setWriteError] = useState(false);
  const storageError = restoredOrder.failed || writeError;

  const orderedBranches = order.map((id) => branches.find((branch) => branch.id === id)).filter((branch): branch is BranchTab => Boolean(branch));
  const activeBranch = orderedBranches.find((branch) => branch.id === activeBranchId) ?? orderedBranches[0];

  function moveBranch(draggedId: string, targetId: string) {
    if (draggedId === targetId) return;
    const nextOrder = [...order];
    const fromIndex = nextOrder.indexOf(draggedId);
    const toIndex = nextOrder.indexOf(targetId);
    if (fromIndex < 0 || toIndex < 0) return;
    nextOrder.splice(fromIndex, 1);
    const targetIndex = nextOrder.indexOf(targetId);
    nextOrder.splice(fromIndex < toIndex ? targetIndex + 1 : targetIndex, 0, draggedId);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(nextOrder));
      window.dispatchEvent(new Event(orderChangedEvent));
      setWriteError(false);
    } catch (error) {
      if (error instanceof DOMException) setWriteError(true);
      else throw error;
    }
  }

  function handleDrop(event: DragEvent<HTMLButtonElement>, targetId: string) {
    event.preventDefault();
    if (draggedBranchId) moveBranch(draggedBranchId, targetId);
    setDraggedBranchId(null);
  }

  return <>
    <div className="dataset-branch-tabs" role="tablist" aria-label={t("Lens dataset branches")}>
      {orderedBranches.map((branch) => (
        <button
          key={branch.id}
          id={`dataset-lens-tab-${branch.id}`}
          type="button"
          role="tab"
          aria-selected={activeBranch?.id === branch.id}
          aria-controls={`dataset-lens-panel-${branch.id}`}
          className={`dataset-branch-tab${activeBranch?.id === branch.id ? " active" : ""}${draggedBranchId === branch.id ? " dragging" : ""}`}
          draggable
          onClick={() => setActiveBranchId(branch.id)}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", branch.id);
            setDraggedBranchId(branch.id);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }}
          onDrop={(event) => handleDrop(event, branch.id)}
          onDragEnd={() => setDraggedBranchId(null)}
        >
          {branch.name} · {branch.code}
        </button>
      ))}
    </div>
    {storageError && <p className="dataset-save-error" role="alert"><LocalizedText>Could not save or restore your branch tab order in this browser.</LocalizedText></p>}
    {activeBranch && <div
      id={`dataset-lens-panel-${activeBranch.id}`}
      role="tabpanel"
      aria-labelledby={`dataset-lens-tab-${activeBranch.id}`}
      className="dataset-branch-tab-panel"
    >
      {activeBranch.content}
    </div>}
  </>;
}
