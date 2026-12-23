"use client";

import { useState } from "react";
import Image from "next/image";
import { LocalizedText } from "@/components/language-provider";
import {
  cancelOpticalOrderBranchTransferAction,
  dispatchOpticalOrderBranchTransferReturnAction,
  dispatchOpticalOrderBranchTransferAction,
  rejectOpticalOrderBranchTransferAction,
  receiveOpticalOrderBranchTransferReturnAction,
  receiveOpticalOrderBranchTransferAction,
  requestOpticalOrderBranchTransferAction,
} from "@/app/optical-branch-transfer-actions";

type BranchOption = { id: string; label: string };
export type OpticalBranchTransferOption = {
  id: string;
  status: string;
  sourceBranchId: string;
  sourceBranchName: string;
  destinationBranchId: string;
  destinationBranchName: string;
  requestNote: string | null;
  dispatchReference: string | null;
  dispatchNote: string | null;
  receiptNote: string | null;
  receivedByName: string | null;
  receiverIdentityRef: string | null;
  receiverSignatureRef: string | null;
  returnDispatchReference: string | null;
  returnHandedToName: string | null;
  returnReceivedByName: string | null;
  returnIdentityRef: string | null;
  returnSignatureRef: string | null;
  returnNote: string | null;
  receiptDocuments: { id: string; category: string; originalName: string; mediaType: string; byteSize: number }[];
};

export function OpticalBranchTransfer({
  orderId,
  currentBranchId,
  branches,
  transfer,
  canManage,
  busy,
  runAction,
}: {
  orderId: string;
  currentBranchId: string;
  branches: BranchOption[];
  transfer: OpticalBranchTransferOption | null;
  canManage: boolean;
  busy: boolean;
  runAction: (action: () => Promise<{ error?: string; success?: string }>) => void;
}) {
  const [photoError, setPhotoError] = useState("");
  const [photoUploading, setPhotoUploading] = useState(false);
  if (!canManage && !transfer) return null;
  const canReceiveHere = transfer?.destinationBranchId === currentBranchId;
  const canDispatchReturnHere = transfer?.destinationBranchId === currentBranchId;
  const canReceiveReturnHere = transfer?.sourceBranchId === currentBranchId;
  const terminal = !transfer || ["RECEIVED", "REJECTED", "CANCELLED", "NOT_REQUIRED"].includes(transfer.status);

  async function submitReceiptWithPhoto(
    event: React.FormEvent<HTMLFormElement>,
    receiptType: "BRANCH_RECEIPT" | "RETURN_RECEIPT",
    completeReceipt: (formData: FormData) => void,
  ) {
    event.preventDefault();
    setPhotoError("");
    const formData = new FormData(event.currentTarget);
    const photo = formData.get("receiptPhoto");
    if (!(photo instanceof File) || photo.size === 0) {
      completeReceipt(formData);
      return;
    }

    setPhotoUploading(true);
    try {
      const uploadData = new FormData();
      uploadData.set("receiptType", receiptType);
      uploadData.set("photo", photo);
      const response = await fetch(`/api/optical-order-transfers/${transfer!.id}/receipt-photo`, {
        method: "POST",
        body: uploadData,
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setPhotoError(result.error ?? "Receipt photo upload failed.");
        return;
      }
      completeReceipt(formData);
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : "Receipt photo upload failed.");
    } finally {
      setPhotoUploading(false);
    }
  }

  return <details className="optical-branch-transfer">
    <summary><LocalizedText>Branch transfer and custody</LocalizedText>{transfer ? <> · <LocalizedText>{transfer.status.replaceAll("_", " ")}</LocalizedText></> : ""}</summary>
    {transfer && <p className="order-note">
      <LocalizedText>From branch</LocalizedText>: {transfer.sourceBranchName} · <LocalizedText>To branch</LocalizedText>: {transfer.destinationBranchName}
      {transfer.dispatchReference ? <> · <LocalizedText>Dispatch reference</LocalizedText>: {transfer.dispatchReference}</> : ""}
      {transfer.receivedByName ? <> · <LocalizedText>Received by</LocalizedText>: {transfer.receivedByName}</> : ""}
      {transfer.receiverIdentityRef ? <> · <LocalizedText>Identity reference</LocalizedText>: {transfer.receiverIdentityRef}</> : ""}
      {transfer.receiverSignatureRef ? <> · <LocalizedText>Signature reference</LocalizedText>: {transfer.receiverSignatureRef}</> : ""}
      {transfer.returnDispatchReference ? <> · <LocalizedText>Return dispatch reference</LocalizedText>: {transfer.returnDispatchReference}</> : ""}
      {transfer.returnHandedToName ? <> · <LocalizedText>Return handed to</LocalizedText>: {transfer.returnHandedToName}</> : ""}
      {transfer.returnReceivedByName ? <> · <LocalizedText>Return received by</LocalizedText>: {transfer.returnReceivedByName}</> : ""}
      {transfer.returnIdentityRef ? <> · <LocalizedText>Return identity reference</LocalizedText>: {transfer.returnIdentityRef}</> : ""}
      {transfer.returnSignatureRef ? <> · <LocalizedText>Return signature reference</LocalizedText>: {transfer.returnSignatureRef}</> : ""}
      {transfer.returnNote ? <> · <LocalizedText>Return note</LocalizedText>: {transfer.returnNote}</> : ""}
    </p>}
    {!!transfer?.receiptDocuments.length && <div className="optical-transfer-receipt-photos">
      {transfer.receiptDocuments.map((document) => <figure key={document.id}>
        <a href={`/api/optical-workflow-documents/${document.id}?inline=1`} target="_blank" rel="noreferrer">
          <Image
            src={`/api/optical-workflow-documents/${document.id}?inline=1`}
            alt={document.originalName}
            width={440}
            height={380}
            unoptimized
          />
        </a>
        <figcaption><LocalizedText>{document.category}</LocalizedText> · {document.originalName}</figcaption>
      </figure>)}
    </div>}
    {canManage && terminal && <form className="management-form" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void runAction(() => requestOpticalOrderBranchTransferAction({
        orderId,
        destinationBranchId: String(form.get("destinationBranchId") ?? ""),
        note: String(form.get("note") ?? ""),
      }));
    }}>
      <label><LocalizedText>Destination branch (select current branch to record no transfer required)</LocalizedText>
        <select name="destinationBranchId" defaultValue={currentBranchId} required>
          {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.label}</option>)}
        </select>
      </label>
      <label><LocalizedText>Transfer reason / not-required note</LocalizedText><input name="note" maxLength={500}/></label>
      <button className="secondary-button action-button" disabled={busy}><LocalizedText>Request or record transfer</LocalizedText></button>
    </form>}
    {canManage && transfer?.status === "REQUESTED" && transfer.sourceBranchId === currentBranchId && <div className="management-form">
      <form onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void runAction(() => dispatchOpticalOrderBranchTransferAction({
          transferId: transfer.id,
          handedToName: String(form.get("handedToName") ?? ""),
          dispatchReference: String(form.get("dispatchReference") ?? ""),
          note: String(form.get("note") ?? ""),
        }));
      }}>
        <label><LocalizedText>Handed to (courier / receiving staff)</LocalizedText><input name="handedToName" minLength={2} maxLength={120} required/></label>
        <label><LocalizedText>Package or dispatch reference</LocalizedText><input name="dispatchReference" minLength={2} maxLength={100} required/></label>
        <label><LocalizedText>Dispatch note</LocalizedText><input name="note" maxLength={500}/></label>
        <button className="primary-button action-button" disabled={busy}><LocalizedText>Dispatch order</LocalizedText></button>
      </form>
      <form onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void runAction(() => cancelOpticalOrderBranchTransferAction({
          transferId: transfer.id,
          note: String(form.get("cancelNote") ?? ""),
        }));
      }}>
        <label><LocalizedText>Cancellation reason</LocalizedText><input name="cancelNote" minLength={3} maxLength={500} required/></label>
        <button className="text-button danger-text" type="submit" disabled={busy}><LocalizedText>Cancel transfer request</LocalizedText></button>
      </form>
    </div>}
    {canManage && transfer?.status === "DISPATCHED" && canReceiveHere && <form className="management-form" onSubmit={(event) => {
      void submitReceiptWithPhoto(event, "BRANCH_RECEIPT", (form) => {
        void runAction(() => receiveOpticalOrderBranchTransferAction({
          transferId: transfer.id,
          receivedByName: String(form.get("receivedByName") ?? ""),
          identityRef: String(form.get("identityRef") ?? ""),
          signatureRef: String(form.get("signatureRef") ?? ""),
          note: String(form.get("note") ?? ""),
        }));
      });
    }}>
      <label><LocalizedText>Receiving employee / recipient</LocalizedText><input name="receivedByName" minLength={2} maxLength={120} required/></label>
      <label><LocalizedText>Receiver identity reference</LocalizedText><input name="identityRef" minLength={2} maxLength={100} required/></label>
      <label><LocalizedText>Receipt signature reference</LocalizedText><input name="signatureRef" minLength={2} maxLength={500} required/></label>
      <label><LocalizedText>Receipt inspection note</LocalizedText><input name="note" maxLength={500}/></label>
      <label><LocalizedText>Optional receipt photo (JPEG, PNG, or WebP; up to 10 MB)</LocalizedText><input type="file" name="receiptPhoto" accept="image/jpeg,image/png,image/webp"/></label>
      <button className="primary-button action-button" disabled={busy || photoUploading}><LocalizedText>Confirm branch receipt</LocalizedText></button>
    </form>}
    {canManage && transfer?.status === "DISPATCHED" && canReceiveHere && <form className="management-form" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void runAction(() => rejectOpticalOrderBranchTransferAction({
        transferId: transfer.id,
        note: String(form.get("rejectionNote") ?? ""),
      }));
    }}>
      <label><LocalizedText>Receipt rejection reason / damage details</LocalizedText><input name="rejectionNote" minLength={3} maxLength={500} required/></label>
      <button className="text-button danger-text" disabled={busy}><LocalizedText>Reject receipt and alert source branch</LocalizedText></button>
    </form>}
    {canManage && transfer?.status === "RETURN_REQUIRED" && canDispatchReturnHere && <form className="management-form" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void runAction(() => dispatchOpticalOrderBranchTransferReturnAction({
        transferId: transfer.id,
        handedToName: String(form.get("returnHandedToName") ?? ""),
        dispatchReference: String(form.get("returnDispatchReference") ?? ""),
        note: String(form.get("returnDispatchNote") ?? ""),
      }));
    }}>
      <label><LocalizedText>Return handed to (courier / staff)</LocalizedText><input name="returnHandedToName" minLength={2} maxLength={120} required/></label>
      <label><LocalizedText>Return dispatch reference</LocalizedText><input name="returnDispatchReference" minLength={2} maxLength={100} required/></label>
      <label><LocalizedText>Return dispatch note</LocalizedText><input name="returnDispatchNote" maxLength={500}/></label>
      <button className="primary-button action-button" disabled={busy}><LocalizedText>Dispatch rejected package to source</LocalizedText></button>
    </form>}
    {canManage && transfer?.status === "RETURN_DISPATCHED" && canReceiveReturnHere && <form className="management-form" onSubmit={(event) => {
      void submitReceiptWithPhoto(event, "RETURN_RECEIPT", (form) => {
        void runAction(() => receiveOpticalOrderBranchTransferReturnAction({
          transferId: transfer.id,
          receivedByName: String(form.get("returnReceivedByName") ?? ""),
          identityRef: String(form.get("returnIdentityRef") ?? ""),
          signatureRef: String(form.get("returnSignatureRef") ?? ""),
          note: String(form.get("returnReceiptNote") ?? ""),
        }));
      });
    }}>
      <label><LocalizedText>Return receiving employee</LocalizedText><input name="returnReceivedByName" minLength={2} maxLength={120} required/></label>
      <label><LocalizedText>Return receiver identity reference</LocalizedText><input name="returnIdentityRef" minLength={2} maxLength={100} required/></label>
      <label><LocalizedText>Return receipt signature reference</LocalizedText><input name="returnSignatureRef" minLength={2} maxLength={500} required/></label>
      <label><LocalizedText>Return condition note</LocalizedText><input name="returnReceiptNote" maxLength={500}/></label>
      <label><LocalizedText>Optional return receipt photo (JPEG, PNG, or WebP; up to 10 MB)</LocalizedText><input type="file" name="receiptPhoto" accept="image/jpeg,image/png,image/webp"/></label>
      <button className="primary-button action-button" disabled={busy || photoUploading}><LocalizedText>Confirm returned package receipt</LocalizedText></button>
    </form>}
    {photoError && <p className="error-message" role="alert">{photoError}</p>}
    {canManage && transfer?.status === "DISPATCHED" && !canReceiveHere && <p className="order-note"><LocalizedText>The destination branch must confirm receipt with its linked employee account.</LocalizedText></p>}
  </details>;
}
