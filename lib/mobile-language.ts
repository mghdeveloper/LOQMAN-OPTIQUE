export type MobileLanguage = "en" | "fr" | "ar";

export function getMobileLanguage(request: Request): MobileLanguage {
  const accepted = request.headers.get("accept-language")?.split(",") ?? [];
  for (const entry of accepted) {
    const language = entry.split(";")[0]?.trim().toLowerCase().split("-")[0];
    if (language === "ar" || language === "fr" || language === "en") return language;
  }
  return "en";
}

const reconciliationNotes: Record<string, Record<Exclude<MobileLanguage, "en">, string>> = {
  "Missing branch sales entry": {
    ar: "لم يتم تسجيل مبيعات الفرع",
    fr: "Saisie des ventes de l’agence manquante",
  },
  "Missing reception costs": {
    ar: "تكاليف الاستقبال غير مسجلة",
    fr: "Coûts de réception manquants",
  },
  "Missing lens cost": {
    ar: "تكلفة العدسات غير مسجلة",
    fr: "Coût des verres manquant",
  },
  "Missing daily invoice and payment entry": {
    ar: "إدخال الفاتورة والدفعة اليومية غير مسجل",
    fr: "Saisie de la facture et du paiement journalier manquante",
  },
  "Missing branch payment for previous invoice": {
    ar: "دفعة الفرع للفاتورة السابقة غير مسجلة",
    fr: "Paiement de l’agence pour l’ancienne facture manquant",
  },
  "Missing daily payment for previous invoice": {
    ar: "الدفعة اليومية للفاتورة السابقة غير مسجلة",
    fr: "Paiement journalier de l’ancienne facture manquant",
  },
  "Old payment differs": {
    ar: "يوجد اختلاف في دفعة الفاتورة السابقة",
    fr: "Écart sur le paiement de l’ancienne facture",
  },
  "Duplicate station entry": {
    ar: "يوجد إدخال مكرر لهذا القسم",
    fr: "Saisie en double pour cette section",
  },
  "Glasses cost differs": {
    ar: "تكلفة العدسات غير متطابقة",
    fr: "Le coût des verres ne correspond pas",
  },
  "New payment differs": {
    ar: "يوجد اختلاف في الدفعة الجديدة",
    fr: "Écart sur le nouveau paiement",
  },
  "Network item description missing": {
    ar: "وصف الأصناف غير مسجل في إدخال الشبكة",
    fr: "Description des articles manquante dans la saisie réseau",
  },
};

export function localizeReconciliationNote(note: string, language: MobileLanguage): string {
  return language === "en" ? note : reconciliationNotes[note]?.[language] ?? note;
}

export function branchDatasetNotification(
  language: MobileLanguage,
  branchName: string,
  invoiceNumber: string,
  station: "branch" | "branch_old_balance",
) {
  const title = station === "branch"
    ? {
        en: "New branch invoice",
        fr: "Nouvelle facture d’agence",
        ar: "فاتورة جديدة من الفرع",
      }[language]
    : {
        en: "Previous invoice payment recorded",
        fr: "Paiement d’une ancienne facture enregistré",
        ar: "تم تسجيل دفعة فاتورة سابقة",
      }[language];
  const body = station === "branch"
    ? {
        en: `${branchName} · Invoice #${invoiceNumber}`,
        fr: `${branchName} · Facture n° ${invoiceNumber}`,
        ar: `${branchName} · الفاتورة رقم ${invoiceNumber}`,
      }[language]
    : {
        en: `${branchName} · Previous invoice #${invoiceNumber}`,
        fr: `${branchName} · Ancienne facture n° ${invoiceNumber}`,
        ar: `${branchName} · الفاتورة السابقة رقم ${invoiceNumber}`,
      }[language];
  return { title, body };
}
