import Link from "next/link";
import { Fragment } from "react";
import {
  BadgeCheck,
  BookOpen,
  Boxes,
  Building2,
  CircleAlert,
  ClipboardCheck,
  Database,
  FileText,
  Landmark,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import type { ReactNode } from "react";

const sections = [
  ["overview", "ملخص تنفيذي"],
  ["architecture", "البنية التقنية وتدفق البيانات"],
  ["access", "المستخدمون والأدوار والصلاحيات"],
  ["branches", "الفروع والهيكل التنظيمي"],
  ["customers", "العملاء والوصفات"],
  ["catalog", "المنتجات والخدمات والتسعير"],
  ["inventory", "المخزون والمستودعات"],
  ["sales", "المبيعات والفواتير والتحصيل"],
  ["purchasing", "الموردون والمشتريات"],
  ["workflow", "دورة الطلب ومحرك سير العمل"],
  ["laboratory", "المختبر والقياسات والجودة"],
  ["transport", "النقل والعهدة بين المواقع"],
  ["issues", "المشكلات والجودة وإعادة العمل"],
  ["insurance", "التأمين والضمان وخدمة ما بعد البيع"],
  ["costs", "الوقت والتكلفة والمحاسبة"],
  ["workspace", "مساحة عملي ولوحات التحكم"],
  ["notifications", "التنبيهات والتصعيد"],
  ["reports", "التقارير والتحليلات"],
  ["security", "الأمان والملفات والنسخ الاحتياطي"],
  ["scale", "المرونة والتوسع"],
  ["risks", "المخاطر ونقاط الضعف"],
  ["scenarios", "اختبارات السيناريوهات الواقعية"],
  ["coverage", "خريطة التغطية الوظيفية"],
  ["roadmap", "التوصيات وخارطة الطريق"],
  ["questions", "حدود الفحص وأسئلة المتابعة"],
] as const;

function Section({
  id,
  number,
  title,
  summary,
  children,
  open = false,
}: {
  id: string;
  number: number;
  title: string;
  summary: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details id={id} className="optical-guide-section" open={open}>
      <summary>
        <span className="optical-guide-section-number">{String(number).padStart(2, "0")}</span>
        <span className="optical-guide-section-title">
          <strong>{title}</strong>
          <small>{summary}</small>
        </span>
        <span className="optical-guide-chevron" aria-hidden="true">⌄</span>
      </summary>
      <div className="optical-guide-section-content">{children}</div>
    </details>
  );
}

function DataTable({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return (
    <div className="optical-guide-table-wrap">
      <table className="optical-guide-table">
        <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
        <tbody>{rows.map((row, rowIndex) => (
          <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Evidence({ children }: { children: ReactNode }) {
  return <p className="optical-guide-evidence"><strong>مرجع التنفيذ:</strong> {children}</p>;
}

function Code({ children }: { children: ReactNode }) {
  return <code dir="ltr" className="optical-guide-code">{children}</code>;
}

const defaultRoles: { role: string; scope: string; permissions: string }[] = [
  { role: "Super Administrator", scope: "مسؤول النظام الأول؛ يتجاوز فحوص الصلاحيات المعتادة.", permissions: "كل أكواد الصلاحيات التي يزرعها bootstrap، مع صلاحية الوصول الشامل للفروع." },
  { role: "Company Administrator", scope: "إدارة الشركة والفروع والمستخدمين والإعدادات.", permissions: "إدارة الأدوار والفروع والموظفين والأسعار والمخزون والموردين والشراء والمالية والمحاسبة والتقارير وسير الطلبات والتأمين." },
  { role: "Group Administrator", scope: "وصول واسع عبر الشركة ووحدات التشغيل.", permissions: "قائمة الصلاحيات المزروعة باستثناء manage_roles وapprove_account_requests؛ لا تفترض أنه يستطيع إدارة الأدوار أو اعتماد طلبات الحساب." },
  { role: "Global Operations Manager", scope: "قراءة ومتابعة مركزية مع بعض إجراءات التشغيل.", permissions: "view_all_branches، عرض أغلب وحدات التشغيل، manage_products، manage_inventory، transfer_inventory، approve_purchase_orders، إدارة المواعيد والمرتجعات." },
  { role: "Regional Manager", scope: "قراءة وإشراف إقليمي محدود.", permissions: "عرض الفروع والمنتجات والمخزون والموردين والشراء والعملاء والمبيعات والطلبات والمختبر والتقارير؛ نقل المخزون والمواعيد والمرتجعات." },
  { role: "Branch Manager", scope: "إدارة فرع المستخدم ونطاقه.", permissions: "إدارة مخزون الفرع واستلامه ونقله، الطلبات والمختبر ومراحل بصرية محددة، العملاء والمبيعات والمواعيد والتأمين وتقارير الفرع." },
  { role: "Sales Manager", scope: "المبيعات والفريق وطلبات العملاء.", permissions: "العملاء والوصفات والمبيعات والتحصيل والطلبات والمختبر وسير العمل وإدارة مستهدَفات المبيعات والولاء والدعم والتأمين." },
  { role: "Optical Specialist", scope: "العمل البصري والوصفات والمختبر.", permissions: "عرض المنتجات والعملاء والوصفات والمبيعات والطلبات والمختبر؛ إدارة سير العمل، والاستلام وإرسال المواصفات والتحقق والقص والتجميع وفحص الجودة والتسليم؛ إنشاء طلب تأمين." },
  { role: "Sales Employee", scope: "استقبال العميل والبيع والمتابعة الأساسية.", permissions: "عرض المنتجات والعملاء؛ إنشاء العملاء والبيع والتحصيل؛ عرض الطلبات وسير العمل؛ intake واستلام الفرع وتسليم العميل؛ إشعارات ودعم وإنشاء طلب تأمين." },
  { role: "Cashier", scope: "نقطة البيع والتحصيل.", permissions: "view_products، create_customers، view_customers، create_sales، view_sales، collect_invoice_payments، workflow_step_customer_delivery، create_insurance_requests." },
  { role: "Purchasing Manager", scope: "الموردون وأوامر الشراء والاستلام.", permissions: "view/create/approve purchase orders، receive_goods، الموردون والمنتجات والمخزون والمستودعات واللوجستيات؛ workflow_step_supplier_lens_order." },
  { role: "Inventory Manager", scope: "المخزون والمستودعات والحركة.", permissions: "manage_inventory، adjust_inventory، receive_goods، transfer_inventory، الموردون والمشتريات والمستودعات واللوجستيات والتقارير." },
  { role: "Warehouse Employee", scope: "تنفيذ حركات المستودع.", permissions: "view_products، view_inventory، manage_inventory، adjust_inventory، transfer_inventory." },
  { role: "Finance Manager", scope: "المالية والمحاسبة والميزانيات.", permissions: "view_finances، view_sales، manage_payments، manage_bank_accounts، manage_customer_credit، manage_accounting، التقارير والميزانيات والعمولات واعتمادها وصرفها." },
  { role: "Accountant", scope: "تسجيل ومراجعة العمليات المالية.", permissions: "view_finances، view_sales، manage_payments، manage_bank_accounts، manage_customer_credit، manage_accounting، التقارير وتصديرها وعرض الميزانيات." },
  { role: "HR Manager", scope: "إدارة الموظفين.", permissions: "manage_employees، view_targets_commissions، manage_targets_commissions." },
  { role: "Auditor", scope: "قراءة بيانات الرقابة والمالية.", permissions: "view_finances، view_sales، view_reports، export_reports، view_audit_logs." },
  { role: "Read-only Executive", scope: "الاطلاع التنفيذي.", permissions: "عرض لوحة القيادة والفروع والمنتجات والمخزون والموردين والعملاء والمبيعات والمالية والتقارير والإشعارات والميزانيات واللوجستيات وسير العمل." },
];

const workflowStages = [
  ["ORDER_REGISTRATION", "الاستقبال وتسجيل الطلب", "المبيعات / الاستقبال", "Hub-spoke؛ ينشأ الطلب كسجل فعلي وتُسجل بيانات العميل والفرع والصنف."],
  ["DOCUMENT_PREPARATION", "تجهيز ملف الطلب", "المبيعات / intake", "كلا المسارين؛ تحقق المستندات المطلوبة، ومن ضمنها بطاقة الإطار والوصفة حسب سياسة التوثيق."],
  ["FRAME_REQUEST", "تدبير الإطار", "المبيعات ثم المشتريات", "شرطي؛ إطار من مخزون الفرع أو شراء مرتبط وموافقة واستلام ثم حجز وفحص."],
  ["OUTBOUND_DELIVERY", "إرسال الطلب إلى المركز", "التوصيل / الفرع المصدر", "Hub-spoke فقط للفروع غير المركزية؛ سجل إرسال/مرجع وعهدة."],
  ["MAIN_BRANCH_RECEPTION", "استلام المركز الرئيسي", "موظف الاستلام بالمركز", "Hub-spoke للفروع التابعة؛ تحقق من الشحنة وحالتها وتسجيل الاستلام والعهدة."],
  ["LENS_SPECS_FORWARD", "إرسال مواصفات العدسات", "أخصائي بصريات / منسق", "Hub-spoke عند وجود عدسات؛ الوصفة المحفوظة ومواصفات كل عين ومرجع التسليم."],
  ["LENS_SUPPLIER_ORDER", "طلب العدسات من المورد", "المشتريات", "Hub-spoke عند الحاجة؛ شرط أمر شراء مرتبط ومورد/فرع/منظمة صحيحين وموافقة."],
  ["LENS_VERIFICATION", "فحص العدسات المستلمة", "الاستلام / أخصائي بصريات", "Hub-spoke عند الحاجة؛ فحص العين وSPH/CYL/AXIS/ADD والقطر والعائلة والمصنّع؛ الرفض يسجل عدم تطابق."],
  ["LENS_PROCUREMENT", "توريد العدسات وفحصها", "المشتريات / الاستلام", "مسار standard عند الحاجة؛ متطلب توريد مرتبط وأمر شراء/كمية واستلام ومواصفات مقبولة."],
  ["LAB_CUTTING_FITTING", "قص العدسات وتركيبها", "فني المختبر", "Hub-spoke؛ وظيفة مختبر مرتبطة بالطلب، عمل مسجل، معايير قياس وفحص."],
  ["ASSEMBLY", "التجميع والملاءمة", "المختبر / الأخصائي", "Standard؛ سجل مختبر ونتيجة تجميع مرتبطة."],
  ["FINAL_ASSEMBLY", "التجميع النهائي والتعبئة", "المختبر", "Hub-spoke؛ فحص الإطار والعدستين والتنظيف والحافظة والمرفقات."],
  ["FINAL_QUALITY_CONTROL", "مراقبة الجودة النهائية", "مفتش جودة", "Standard؛ وظيفة مختبر READY، قائمة فحص ناجحة وفحص مصرح به."],
  ["FINAL_QC", "الفحص النهائي بالمركز", "فني الفحص", "Hub-spoke؛ تحقق الوصفة والعدسات والتجميع، مع إرسال الطلب للفرع بعد النجاح."],
  ["RETURN_DELIVERY", "إعادة الطلب إلى الفرع", "التوصيل / المركز", "Hub-spoke للفروع التابعة؛ شحنة عودة ومرجع عهدة."],
  ["BRANCH_RECEPTION", "استلام الفرع للطلب الجاهز", "موظف الاستلام بالفرع", "Hub-spoke؛ إثبات الوصول وفحص المحتويات والحالة."],
  ["INSURANCE_PROCESSING", "معالجة أوراق التأمين", "موظف مخوّل", "اختياري حسب القالب؛ طلب مرتبط ونتيجة مسجلة، ويمكن أن يسير بالتوازي مع بعض مراحل الإنتاج."],
  ["ACCESSORIES", "تجهيز الإكسسوارات", "التجميع / المخزون", "اختياري في standard؛ تجهيز فعلي أو سبب عدم الحاجة بموافقة مخولة."],
  ["READY_FOR_CUSTOMER", "اعتماد الجاهزية", "مسؤول الجودة / الفرع", "Standard؛ اكتمال المراحل الإلزامية والجودة والمتطلبات المالية."],
  ["CUSTOMER_NOTIFICATION", "إشعار العميل", "خدمة العملاء / المبيعات", "Standard؛ تسجيل وسيلة الاتصال ووقته ونتيجته والموظف."],
  ["CUSTOMER_DELIVERY", "تسليم العميل", "موظف الفرع", "Hub-spoke؛ سجل استلام موثق، اكتمال المراحل، دفع كامل، ولا توجد مشكلة حاجبة."],
  ["DELIVERED", "تأكيد التسليم النهائي", "موظف التسليم", "Standard؛ التسليم يتطلب إشعاراً موثقاً ودفع الفاتورة وتسجيل العهدة."],
];

const modules: { name: string; status: string; route: string; evidence: string }[] = [
  { name: "الفروع والإعداد والجاهزية", status: "مكتملة مع خطوات تهيئة", route: "/branches · /setup", evidence: "Branch، BranchOperationalConfig، SetupStep" },
  { name: "المنتجات والكتالوج", status: "مكتملة للكتالوج والمتغيرات", route: "/products", evidence: "ProductCatalog، product-actions.ts، Product/ProductVariant" },
  { name: "الأسعار ومصفوفات العدسات", status: "جزئية/محدودة", route: "/products", evidence: "LensPricingManager، lens-pricing-actions.ts، LensPricingMatrix*" },
  { name: "المخزون والمستودعات", status: "مكتملة للحركات المعتادة", route: "/inventory · /warehouses", evidence: "adjustInventoryAction، inventory-batches.ts، InventoryMovement" },
  { name: "مواقع الرفوف", status: "مكتملة كأساس", route: "/warehouses", evidence: "WarehouseLocation، InventoryLocationBalance، WarehouseLocationMovement" },
  { name: "نقل مخزون الفروع", status: "مكتملة للحالات المسجلة", route: "/transfers", evidence: "StockTransfer، lot allocations، transitionStockTransferAction" },
  { name: "الموردون والمشتريات", status: "مكتملة جزئياً", route: "/suppliers · /purchasing", evidence: "PurchaseOrder، receivePurchaseOrderAction، supplier ledger" },
  { name: "العملاء والدمج والسجل", status: "مكتملة جزئياً", route: "/customers", evidence: "CustomerWorkspace، mergeCustomerRecordsAction، CustomerTimelineEvent" },
  { name: "الوصفات الطبية", status: "مكتملة مع حماية خاصة", route: "/prescriptions", evidence: "PrescriptionWorkspace، revisions، access logs" },
  { name: "نقطة البيع", status: "مكتملة للمعاملات المسجلة", route: "/pos", evidence: "PosCheckout، checkoutSaleAction، Sale/SalePayment" },
  { name: "الفواتير والتحصيل", status: "مكتملة مع قيود الإعداد", route: "/invoices", evidence: "invoice-actions.ts، invoice ledger، PaymentReversal" },
  { name: "الطلبات البصرية", status: "مكتملة لمسارات معرفة", route: "/orders · /my-workspace", evidence: "OpticalOrder، optical-sales-actions.ts، workflow engine" },
  { name: "المختبر والجودة", status: "مكتملة كأساس تشغيلي", route: "/laboratory", evidence: "LabJob، LabWorkstation، LabTimerEntry، QC policies" },
  { name: "التأمين", status: "تتبع مستندات فقط؛ لا تكامل شركة تأمين", route: "/insurance", evidence: "InsuranceClaimRequest، create/update actions" },
  { name: "المواعيد", status: "مكتملة للجدولة الداخلية", route: "/appointments", evidence: "Appointment، overlap checks" },
  { name: "الإرجاع والضمان", status: "مكتملة مع فحص واسترداد محدود", route: "/returns", evidence: "CustomerReturn، CreditNote، transitionCustomerReturnAction" },
  { name: "المالية والصندوق", status: "جزئية؛ تعتمد على تهيئة صحيحة", route: "/finance", evidence: "FinanceEntry، CashSession، FinanceTransfer" },
  { name: "المحاسبة", status: "أساس دفتر مزدوج وليس تقارير مالية كاملة", route: "/accounting", evidence: "Account، JournalEntry، FiscalPeriod" },
  { name: "الموارد البشرية", status: "جزئية", route: "/hr", evidence: "Employee، Attendance، LeaveRequest، EmployeeShift" },
  { name: "التقارير والتحليلات", status: "جزئية ومحدودة بالبيانات المحملة", route: "/reports · /sales-dashboard", evidence: "ManagementReportsWorkspace، ManagementAnalyticsDashboard" },
  { name: "الميزانيات والعمولات", status: "موجودة مع موافقات", route: "/budgets · /targets-commissions", evidence: "Budget، SalesTarget، CommissionPayout" },
  { name: "التسويق والولاء", status: "موجودة؛ لا تسليم آلي للحملات", route: "/marketing-loyalty", evidence: "MarketingCampaign، Coupon، LoyaltyLedgerEntry" },
  { name: "اللوجستيات والشحنات", status: "تتبع يدوي للحالات", route: "/logistics", evidence: "Shipment، ShipmentEvent؛ لا ربط ناقل خارجي" },
  { name: "مركز سير الموافقات", status: "موجود لقواعد موافقات محددة", route: "/workflow-center", evidence: "WorkflowRule، WorkflowRequest" },
  { name: "دعم العملاء", status: "تذاكر دعم داخلية", route: "/customer-support", evidence: "SupportTicket، SupportTicketMessage" },
  { name: "الإشعارات", status: "داخل التطبيق وتنبيه متصفح محدود", route: "/notifications", evidence: "UserNotification، NotificationPreference، API unread" },
  { name: "المستخدمون والأدوار", status: "مكتملة مع ضوابط تفويض", route: "/users · /account-requests", evidence: "UserAccessManager، role actions، UserRole/UserPermission" },
  { name: "الإعدادات والتدقيق", status: "مكتملة جزئياً حسب الوحدة", route: "/settings · /audit-center", evidence: "AuditLog، SystemSettingsWorkspace" },
];

const expansionScenarios = [
  ["زيادة الفروع إلى 10 أو 20", "مدعوم بنموذج Branch وإعدادات التهيئة؛ لا يوجد حد ثابت سبعة في الكود.", "إعداد + اعتماد readiness لكل فرع؛ راقب أداء التقارير."],
  ["إغلاق أو دمج فرع", "حقول status/onboarding موجودة؛ الطلبات والحركات التاريخية مرتبطة بالفرع.", "إجراء إداري/تطوير محدود؛ لا تحذف السجلات ولا يوجد دمج شامل تلقائي."],
  ["زيادة الموظفين أو تغيير أدوارهم", "مستخدمون وأدوار وصلاحيات ديناميكية.", "إعداد إداري؛ راجع الفروع والصلاحيات والمراجعة الثنائية."],
  ["نقل موظف بين الفروع", "Employee مرتبط بفرع واحد؛ تحديث الملف متاح.", "إجراء HR مع إبطال الوصول القديم والتحقق من المهام الجارية."],
  ["الموظف نفسه يعمل في موقعين", "UserBranchAccess يدعم أكثر من منحة؛ Employee.userId فريد وEmployee.branchId واحد.", "غير ممثل كملفي عمل متزامنين؛ يتطلب نمذجة تكليف متعددة المواقع."],
  ["إضافة مدير أو مدير مناوب", "managerId وdeputyManagerId على الفرع.", "إعداد فقط، مع حساب نشط ونطاق صحيح."],
  ["إضافة قسم", "Department مدعوم ومربوط بالموظفين ومراحل الطلب.", "إعداد إداري؛ لا توجد إدارة مؤسسية عميقة/شجرة إدارات."],
  ["مختبر ثانٍ أو محطات إضافية", "محطات وأعمال مرتبطة بالفرع.", "إعداد محطة/فرع؛ المختبر الخارجي وتكامله يحتاج تطويراً."],
  ["مندوبون ومسارات توصيل أكثر", "نقل الطلب وسجلات عهدة وShipment موجودة.", "تعيين مسؤول يدوي؛ لا جدولة مسارات/تتبع GPS أو تكامل ناقل."],
  ["مستودعات ورفوف إضافية", "Warehouse وWarehouseLocation لكل فرع.", "تهيئة؛ المستودع المركزي خارج الفروع غير ممثل ككيان مستقل واضح."],
  ["موردون ومنتجات وخدمات جديدة", "سجلات منظمة وفئات وسمات ومتغيرات قابلة للإدارة.", "إعداد؛ قواعد أنواع المنتج وسلوكها الخاصة قد تحتاج تطوير."],
  ["نوع طلب أو مرحلة سير جديدة", "القوالب تهيئ المراحل المعرفة وسياساتها وتبعياتها.", "مرحلة جديدة/نوع جديد يحتاج كود وسياسات واختبارات ومهاجرة عند الحاجة."],
  ["شروط تأمين جديدة", "حقول وملاحظات وحالات طلب التأمين.", "إعداد بيانات محدود؛ قواعد شركات التأمين أو الربط الخارجي تحتاج تطويراً."],
  ["طريقة دفع أو عملة إضافية", "طرق الدفع قابلة للتهيئة، والعملات حقول موجودة في عدة سجلات.", "اختبار محاسبي مطلوب؛ التقارير المجمعة لا تثبت تحويل كل عملة إلى أساس موحد."],
  ["تكامل خارجي جديد", "لا توجد بنية تكامل عامة موثقة.", "تطوير API/اعتماد/إعادة محاولة ومراقبة وأمن لكل مزود."],
];

const riskRows = [
  ["عالٍ قبل الإنتاج", "لا يوجد في هذا الفحص دليل على اختبار restore لنسخة احتياطية أو اعتماد بيئة الإنتاج.", "فقد البيانات أو فشل الاستعادة.", "اختبار نسخة احتياطية واستعادة معزولة، وخطة RPO/RTO ومسؤول واضح."],
  ["عالٍ", "لا يظهر MFA أو تحديد معدل محاولات الدخول ضمن مسار login.", "تخمين كلمات المرور وسرقة الحسابات.", "تفعيل MFA وتقييد المحاولات ومراقبة الدخول قبل نشر عام."],
  ["عالٍ", "المستندات والصور تحفظ على filesystem محلي ما لم تضبط مساحة دائمة.", "فقد ملفات عند نشر بلا قرص دائم أو عند فقد الخادم.", "تخزين خاص دائم، نسخ احتياطية واختبار restore."],
  ["عالٍ", "اختبارات PostgreSQL والتزامن تختلف عن اختبارات الوحدات؛ PostgreSQL tests تتطلب TEST_DATABASE_URL.", "سباق في الحجز/الاستلام/تغيير الحالة.", "تشغيل الاختبارات على قاعدة test معزولة وتشغيل E2E للمسارات الحساسة."],
  ["عالٍ", "قالب Hub-spoke يستقبل requiresAccessories لكن مولّد المراحل لا ينشئ ACCESSORIES.", "قد لا يظهر فحص الإكسسوارات في مسار المركز.", "إصلاح توليد المرحلة أو إظهار عدم دعم الخيار بوضوح ثم اختبار الملفين."],
  ["متوسط", "تعريف المرحلة الجديدة محصور في أكواد معروفة؛ القوالب لا تضيف من الصفر كوداً تنفيذياً.", "تغير التشغيل يتطلب نشر كود ومراجعة توافق snapshots القديمة.", "إضافة stage plugin/model لاحقاً عند تكرر الحاجة؛ لا تعميمها قبل ذلك."],
  ["متوسط", "التقارير تعرض عينات/صفحات محدودة وتصدير حتى 2,000 سجل لبعض drill-downs.", "إجمالي تاريخي قد لا يساوي إجمالي النظام.", "إظهار حدود الفترة/الصفحات وإضافة تقارير تجميعية SQL موثوقة."],
  ["متوسط", "لا توجد بوابة بريد/SMS أو شركة تأمين أو carrier مثبتة؛ بعضها تسجيل يدوي.", "المستخدم قد يظن أن الإشعار الخارجي أُرسل.", "تمييز المسجل عن المرسل، وتكامل رسمي عند توفر بيانات مزود."],
  ["متوسط", "الموظف مرتبط بملف فرع واحد، رغم دعم منحة الوصول لعدة فروع.", "التكليف متعدد الفروع/التغطية البديلة لا يطابق نموذج HR.", "إضافة تكليف مؤقت/متعدد المواقع وسجل تفويض."],
  ["متوسط", "مصفوفة التسعير حالياً scope واحد لكل منتج أو مورد أو عام، والنشر من الأكشن مباشر.", "صعوبة تجارب/جداول أسعار متعددة وموافقات وتواريخ مستقبلية.", "إكمال draft/approval/schedule ومصفوفات متعددة قبل توسيع التسعير."],
  ["منخفض إلى متوسط", "مؤشر المبيعات الشهرية يجمع total الفاتورة مع قيمة credit notes؛ دلالة الإشارة تحتاج مطابقة بيانات الائتمان.", "احتمال اعتبار الإشعار الدائن مبيعات موجبة إذا خُزن موجبا.", "اختبار رصيد إشعار دائن حقيقي وتعريف صافي المبيعات من دفتر الأستاذ."],
];

const scenarioRows = [
  ["طلب عادي من فرع المركز", "مسار الطلب والمرحلة والمختبر وQC والإشعار والتسليم موصولة.", "يمنع التسليم حتى اكتمال الدفع والجودة والإشعار والعهدة."],
  ["عدسات متوفرة بالمخزون", "مطابقة مستقلة لليمين واليسار وحجز مخزون محدد.", "المطابقة دقيقة للحقول المدعومة؛ يلزم تحقق قاعدة PostgreSQL للتزامن."],
  ["عدسات خاصة غير متوفرة", "متطلب عدسة، عرض مورد/مهلة/عملة، PO مستقل ومراجعة واستلام مواصفات.", "الفحص يرفض الاختلاف ويولد issue ومهمة استبدال؛ لا يسجلها كمخزون عام."],
  ["إطار يُشترى للطلب", "طلب إطار مرتبط بالطلب، PO، استلام ثم حجز وفحص.", "لا تكتمل الخطوة بمجرد إنشاء طلب الشراء."],
  ["استلام جزئي", "استلام PurchaseOrder يدعم كميات جزئية ورفضاً وتالفاً.", "لم يتحقق استلام هذا المسار على قاعدة test في هذا الفحص."],
  ["مورد يرسل مواصفة خاطئة", "مقارنة الوصفة والمقاس والعائلة والعين؛ توثيق رفض ومشكلة ومهمة.", "منع الإصدار للمختبر حتى قبول العدسة."],
  ["طرد متضرر/ناقص", "استقبال transfer/custody ووجود discrepancy/issue.", "تأمين كامل المعاملة وتزامن التحديث يحتاج تكامل PostgreSQL/E2E."],
  ["غياب الموظف المسند إليه", "إعادة إسناد/توجيه مجموعة لمشرف سير العمل.", "تغطية الغياب ليست جدولة تلقائية؛ يجب تعيين بديل."],
  ["تأخر المورد أو المختبر", "موعد واستحقاق وتصعيد، ومهمة متابعة المورد.", "تنبيه داخل التطبيق؛ لا يوجد إخطار مزود أو SLA مختبر آلي شامل مثبت."],
  ["فشل QC وإعادة العمل", "إعادة فتح مرحلة/دورة تنفيذ وإدارة Issue/Corrective Action.", "المسار موجود؛ دورة rework كاملة E2E لم تثبت في هذا التحقق."],
  ["تغيير مواصفات العميل", "طلب تغيير وموافقة وسجل snapshots ومهام مرتبطة.", "يلزم اختبار إعادة تسعير/إبطال كل حجوزات ومراحل متأثرة لكل حالة."],
  ["رفض التأمين", "يمكن تسجيل status وقرار رفض.", "لا تكامل insurer؛ أثر الرفض على التسليم/استثناءاته يجب ضبطه في القالب."],
  ["إلغاء الطلب", "الحالة والإلغاء موجودان؛ ما قبل الإنتاج يحرر حجوزات.", "الإلغاء بعد استهلاك المخزون أو التزام أمر مورد يمنع أو يحتاج معالجة؛ راجع الرصيد والقيود."],
  ["إرجاع/ضمان", "مرتبط ببيع أصلي مع فحص واختيار restock وإشعار دائن/استرداد.", "الإصلاح الفني الكامل وقطع الغيار غير مثبت كدورة مستقلة."],
  ["العميل لم يحضر", "متابعة/موعد/اتصال يمكن تسجيله.", "لا يوجد جدول تلقائي لإعادة محاولة الاتصال أو رسوم تخزين مثبتة."],
  ["نقل الطلب لفرع آخر", "سجل transfer ثنائي الاتجاه، مرجع، إثبات استلام/عودة وعهدة.", "النقل مادي يديره الموظفون؛ لا تتبع GPS/ناقل."],
  ["مشكلة توقف مرحلة واحدة", "blockScope=TASK/RESOURCE وعناصر affectedTaskCodes.", "يتيح استمرار المراحل غير المتأثرة عندما لا تحددها الاعتمادية."],
  ["مشكلة توقف الطلب كاملاً", "blockScope=ORDER يحجب كل المراحل المفتوحة.", "إعادة الفتح والتحقق موثقة بحالات، ويلزم اختبار تفويض مباشر."],
  ["انقطاع التطبيق أثناء معاملة", "عمليات مهمة تستخدم transaction وidempotency/تعارضات optimistic لبعض المسارات.", "لا وضع Offline؛ راجع إعادة المحاولة وسلامة كل مسار بعينه."],
  ["فتح فرع جديد", "إعداد فرع ومستودع ومستخدمين ومخزون وصندوق وفترة محاسبية.", "لا يعمل تشغيلياً حتى approval readiness واختبار بيع."],
  ["إضافة مستودع/موظف/مندوب", "مستودعات وموظفون قابلون للإدارة؛ التوصيل ليس نظام مسارات.", "تهيئة مع الصلاحيات؛ التوسع المكاني للموظف الواحد محدود بنموذج Employee."],
];

const roadmap = [
  ["قبل تشغيل فعلي", "اختبار restore لنسخة احتياطية؛ اختبارات PostgreSQL معزولة للموافقات والتزامن والاستلام والعهدة؛ E2E لأدوار الفروع؛ مراجعة secrets والتخزين الدائم.", "عالٍ؛ يعتمد على بيئة test وstaging وصاحب تشغيل."],
  ["قبل/أثناء التجربة", "إصلاح غياب ACCESSORIES من Hub-spoke؛ اختبار استرداد/credit note وصافي المبيعات؛ مراجعة إلغاء الطلب مع حجز/PO؛ توثيق مسارات تغطية غياب الموظف.", "متوسط؛ تغييرات محدودة مع اختبارات رجعية."],
  ["تحسين تشغيلي", "تقارير تجميعية دون حد 2,000؛ نسب أداء حسب موظف؛ تقارير SLA ومورد/مختبر؛ مراجعة تعدد العملات.", "متوسط؛ يعتمد على تعريف KPI."],
  ["توسع تدريجي", "إنشاء مسارات مرحلة جديدة قابلة للتهيئة، تكليف متعدد الفروع، تكامل بريد/SMS/ناقل/تأمين، تخزين خاص سحابي.", "متوسط إلى مرتفع حسب المزود والحوكمة."],
  ["تطوير تسعير لاحق", "مصفوفات مسماة متعددة، drafts واعتماد ونشر مجدول، أبعاد وصفة إضافية، تقارير estimated vs actual.", "مرتفع؛ يحتاج اتفاقاً تجارياً على قواعد السعر."],
  ["اختياري", "MFA، تطبيق/إشعارات دفع، فهرسة بحث وتقارير BI، إدارة مستودع خارجي أو مختبر متعاقد.", "يعتمد على سياسة الشركة والتكامل المختار."],
];

export function OpticalSystemGuide() {
  return (
    <main className="workspace optical-guide optical-system-guide" dir="rtl" lang="ar">
      <header className="optical-guide-hero">
        <div className="optical-guide-hero-copy">
          <span className="optical-guide-kicker"><BookOpen size={15} /> مرجع النظام كما هو مطبّق في المشروع</span>
          <h1>دليل Loqman Optique الكامل</h1>
          <p>شرح تشغيلي وتقني للمالك والمدير والموظف والمطور: ما الذي ينفذه النظام اليوم، ما الذي لا ينفذه، وكيف ترتبط وحداته.</p>
          <div className="optical-guide-chips">
            <span><Database size={14} /> PostgreSQL مصدر البيانات</span>
            <span><Workflow size={14} /> مساران لسير الطلب</span>
            <span><ShieldCheck size={14} /> الصلاحيات تُفحص على الخادم</span>
          </div>
        </div>
        <nav className="optical-guide-quick-links" aria-label="روابط النظام">
          <Link href="/my-workspace">مساحة عملي</Link>
          <Link href="/orders">الطلبات</Link>
          <Link href="/products">الكتالوج</Link>
          <Link href="/setup">إعداد الفروع</Link>
        </nav>
      </header>

      <section className="optical-guide-alert">
        <div className="optical-guide-alert-icon"><CircleAlert size={20} /></div>
        <div>
          <strong>نطاق هذا الدليل</strong>
          <p>التحليل مبني على الكود ومخطط Prisma والوثائق الموجودة في المستودع، وليس على فحص قاعدة الإنتاج أو مقابلات الموظفين. الترحيلات المحلية لا تثبت أن بيئة الإنتاج مطابقة. الحالات الموسومة «جزئية» أو «تحتاج اختباراً» لا ينبغي اعتبارها اعتماداً تشغيلياً.</p>
        </div>
      </section>

      <nav className="optical-guide-toc panel" aria-label="فهرس الدليل">
        <div className="optical-guide-toc-heading"><ClipboardCheck size={18} /><div><strong>فهرس الدليل</strong><small>افتح عنواناً أو انتقل مباشرة إلى القسم</small></div></div>
        <div className="optical-guide-toc-grid">
          {sections.map(([id, title], index) => <a key={id} href={`#${id}`}><span>{String(index + 1).padStart(2, "0")}</span>{title}</a>)}
        </div>
      </nav>

      <Section id="overview" number={1} title="ملخص تنفيذي وهوية النظام" summary="الغاية التجارية، الأقسام، وحدود النسخة الحالية." open>
        <div className="optical-guide-stat-grid">
          <article><Building2 /><strong>نظام ERP بصري متعدد الفروع</strong><span>متجر بصريات وطلبات النظارات والمخزون والمالية والموارد البشرية.</span></article>
          <article><Workflow /><strong>الطلب مرتبط بسجلات فعلية</strong><span>عميل، وصفة، طلب، فاتورة، مخزون/توريد، مختبر، مراحل وعهدة.</span></article>
          <article><ShieldCheck /><strong>التنفيذ ليس مجرد واجهة</strong><span>معظم التغييرات المهمة تمر عبر server actions تحقق الصلاحية والنطاق وتكتب إلى PostgreSQL.</span></article>
        </div>
        <p>المنصة مصممة لإدارة شركة تجزئة بصريات تعمل بفروع، مع دورة بيع للنظارات والعدسات، شراء من الموردين، مخزون ومستودعات، ومعالجة طلب بصري قد ينتقل للمركز/المختبر ثم يعود للفرع. كما تشمل محاسبة تشغيلية ودفتر قيود وموظفين وتقارير.</p>
        <h3>ما يعمل بالفعل</h3>
        <ul>
          <li>إدارة فروع ومنتجات ومتغيرات ومخزون بمستوى المستودع والحركة والدفعات.</li>
          <li>البيع والفواتير والمدفوعات وسجلات الذمم، مع معاملات قاعدة بيانات وتحقق مخزون.</li>
          <li>ملفات العملاء والوصفات بإصدارات وسجل وصول، وطلبات بصرية لها نسخة من الوصفة.</li>
          <li>توريد عدسات مخصصة مرتبط بطلب، موافقة شراء مستقلة وفحص مواصفات عند الاستلام.</li>
          <li>سير عمل بصري شرطي، قوالب وإسناد وصلاحيات مراحل ومشكلات وعهدة وتنبيهات.</li>
        </ul>
        <h3>ما لا ينبغي افتراضه</h3>
        <ul>
          <li>وجود صفحة لا يعني تكامل بنك أو بريد أو شركة تأمين أو شركة توصيل؛ معظم تلك الإجراءات إدخال يدوي.</li>
          <li>وجود دفتر محاسبي لا يثبت اكتمال التقارير المالية النظامية أو المطابقة البنكية الكاملة.</li>
          <li>اختبارات الوحدة لا تكفي وحدها لإثبات التزامن في PostgreSQL أو صحة التشغيل الفعلي.</li>
          <li>القوالب تغير شروط المراحل المعروفة، لكنها لا تضيف نوع مرحلة جديداً كاملاً دون تطوير واختبار.</li>
        </ul>
        <Evidence><Code>README.md</Code>، <Code>ARCHITECTURE.md</Code>، <Code>prisma/schema.prisma</Code>، ومسارات server actions المفصلة في الأقسام أدناه.</Evidence>
      </Section>

      <Section id="architecture" number={2} title="البنية التقنية وتدفق البيانات" summary="الواجهة، الخادم، قاعدة البيانات، الملفات، والمهام المجدولة.">
        <div className="optical-guide-architecture" dir="ltr">
          <div>Browser / Next.js UI</div><span>↓ Server Components + Server Actions</span>
          <div>Session cookie → lib/auth.ts → permission + organization/branch scope</div><span>↓ input validation (Zod)</span>
          <div>Business actions → Prisma 7 adapter → PostgreSQL</div><span>↙ transactions, audit, snapshots ↘</span>
          <div>Private local files / durable mounted volume</div><div>Scheduled cron → authenticated Next.js route → DB + in-app notifications</div>
        </div>
        <DataTable headers={["الطبقة", "التنفيذ", "الأثر العملي"]} rows={[
          ["الواجهة", <><Code>Next.js App Router</Code>، React 19، TypeScript، Tailwind CSS</>, "معظم الصفحات Server Components؛ الأجزاء التفاعلية ضمن components."],
          ["الخادم", <><Code>Server Actions</Code> داخل app/*-actions.ts وواجهات Route Handler محدودة.</>, "لا توجد واجهة REST عامة موثقة؛ العقود الداخلية قد تتغير مع الواجهة."],
          ["قاعدة البيانات", <><Code>PostgreSQL</Code> عبر Prisma 7 وPostgreSQL adapter.</>, "المخطط مصدره prisma/schema.prisma؛ التغييرات تأتي بترحيلات."],
          ["الجلسة", <><Code>lib/auth.ts</Code> وSession</>, "رمز عشوائي في cookie، مخزّن كـ hash في قاعدة البيانات، صلاحية 12 ساعة."],
          ["الملفات", "الملف على filesystem، والـmetadata وsha256 في DB.", "يجب حفظ المجلد على تخزين دائم خاص وأخذ نسخة احتياطية منه."],
          ["المجدول", <><Code>render.yaml</Code> يشغل finance يومياً وتنبيه workflow كل 15 دقيقة.</>, "يتطلب secret مشتركاً بطول مناسب وURL صحيحاً؛ فشل الجدول يؤخر التذكيرات."],
        ]} />
        <h3>رحلة كتابة طلب بصري</h3>
        <ol>
          <li>الموظف يرسل نموذجاً من مساحة العمل أو صفحة الطلب.</li>
          <li>الخادم يتحقق من المدخلات، الجلسة، الصلاحية، المؤسسة والفرع، ثم من سجلات العميل والوصفة والمنتجات.</li>
          <li>تكتب معاملة الطلب، نسخة الوصفة/السعر عند انطباقها، الفاتورة/الرصيد، الحجوزات ومراحل workflow ذات الصلة.</li>
          <li>تكتب أحداث التدقيق/الحالة والإشعارات المرتبطة؛ ثم تعاد قراءة البيانات عند تحديث الصفحة أو مساحة العمل.</li>
          <li>يرفع الملف إلى التخزين الخاص، ويحفظ سجل الملف وتجزئته؛ تنزيله يمر بمسار تحقق صلاحية ونطاق.</li>
        </ol>
        <h3>الاعتماد ونقاط الانقطاع</h3>
        <p>PostgreSQL شرط لقراءة وكتابة النظام، كما أن Node.js والخادم مطلوبان لخدمة الواجهة. مهام cron ليست بديلة عن العمل الأساسي لكنها شرط للتذكيرات الدورية. التخزين المحلي شرط لعرض المرفقات؛ إذا فقد المجلد تبقى بيانات الملف في DB دون محتواه. لم يظهر في إعداد النشر مزود بريد أو بوابة دفع أو API ناقل/تأمين.</p>
        <Evidence><Code>app/(erp)/[module]/page.tsx</Code>، <Code>app/actions.ts</Code>، <Code>lib/auth.ts</Code>، <Code>lib/prisma.ts</Code>، <Code>app/api/cron/*</Code>، <Code>render.yaml</Code>.</Evidence>
      </Section>

      <Section id="access" number={3} title="المستخدمون والأدوار والصلاحيات" summary="الحساب، ربط الموظف، التفويض، نطاق الفروع والفصل بين المهام.">
        <p>الحساب <Code>User</Code> لا يساوي ملف الموظف <Code>Employee</Code>. الموظف يرتبط بحساب اختياري، وله فرع وقسم ومنصب ومدير. طلب الحساب العام لا ينشئ دخولاً فورياً: يراجعه مسؤول، يختار الدور والفروع، ثم يرسل رابط تفعيل لمرة واحدة صالحاً 48 ساعة. أول مسؤول ينشأ بأمر bootstrap محلي لمرة واحدة فقط، ويرفض التنفيذ إذا وُجد مستخدم مسبقاً.</p>
        <DataTable headers={["الدور الافتراضي", "النطاق التشغيلي الفعلي المزروع", "تنبيه"]} rows={defaultRoles.map(({ role, scope, permissions }) => [<Code key={role}>{role}</Code>, scope, permissions])} />
        <div className="optical-guide-callout"><strong>مهم: هذا جدول الأدوار الافتراضية، وليس صلاحيات المستخدم الحالية.</strong><p>يمكن للمدير تعديل الدور وإنشاء دور مخصص؛ ويمكن وضع استثناء مباشر سماح/منع للمستخدم. افحص مصفوفة الدور وفروع المستخدم في <Link href="/users">المستخدمين والأدوار</Link> قبل التشغيل. كل الأكواد الحساسة يجب أن تكون أقل ما يلزم.</p></div>
        <DataTable headers={["نوع الصلاحية", "مثال", "ما تسمح به"]} rows={[
          ["دور وظيفي", "Cashier، Optical Specialist، Branch Manager", "حزمة grants افتراضية مرتبطة بمهام العمل."],
          ["صلاحية تقنية", <Code key="receive-goods">receive_goods</Code>, "عملية محددة تُفحص في server action؛ لا تعني تلقائياً حق تحرير كل خطوات الطلب."],
          ["صلاحية خطوة", <Code key="verify-lenses">workflow_step_verify_lenses</Code>, "تنفيذ مرحلة/مجموعة مراحل محددة؛ mappings في optical-workflow-permissions.ts."],
          ["صلاحية إدارة workflow", <Code key="manage-workflow">manage_optical_workflow</Code>, "إسناد وإدارة المراحل والمشكلات والاستثناءات؛ ليست مرادفاً لكل صلاحية وظيفية أو مالية."],
          ["نطاق الفرع", <Fragment key="branch-scope"><Code>UserBranchAccess</Code> و<Code>view_all_branches</Code></Fragment>, "الوصول لبيانات فروع محددة؛ صلاحية إدارة الفروع وحدها لا تمنح رؤية المجموعة."],
          ["تجاوز مستخدم", <Code key="user-override">UserPermission.granted</Code>, "يمكن أن يسمح أو يمنع permission موروثة، مع سجل تدقيق."],
        ]} />
        <h3>الفصل بين المهام والحدود</h3>
        <ul>
          <li>المشتريات تفصل صلاحيات الإنشاء <Code>create_purchase_orders</Code> عن الاعتماد <Code>approve_purchase_orders</Code> وعن الاستلام <Code>receive_goods</Code>.</li>
          <li>المالية تفصل الدفع وإدارة الحسابات، والمخزون عن التسعير والاسترداد.</li>
          <li>الموافقة على فتح فرع لها تحقق readiness؛ صلاحيات الموظف يتم فحصها خادمياً، لا بمجرد إخفاء زر.</li>
          <li>مسار المشتريات يسمح بموافقة مستقلة على PO للعدسات، لكن يجب تدقيق عدم جمع الإنشاء والاعتماد للشخص نفسه في إعدادات الشركة.</li>
          <li>الموظف الذي يغطي فرعاً آخر لا يحصل تلقائياً على Employee profile ثانٍ؛ ملف الموظف واحد لكل User في النموذج الحالي.</li>
        </ul>
        <Evidence><Code>lib/auth.ts</Code>، <Code>lib/permission-overrides.ts</Code>، <Code>prisma/bootstrap-admin.ts</Code>، <Code>app/user-admin-actions.ts</Code>، نماذج User/Employee/Role/Permission.</Evidence>
      </Section>

      <Section id="branches" number={4} title="الفروع والهيكل التنظيمي" summary="كيان قانوني، مناطق، مدير، مستودعات، جاهزية، ونقل.">
        <p>المخطط هرمي: Organization ← LegalEntity/Region ← Branch. لكل فرع عنوان وبلد وعملة وإعداد ضريبة وساعات عمل ومدير ومدير مناوب وحالة ومؤشر Main Hub. إضافة فرع ليست مقيدة بسبعة؛ لكن الفرع الجديد يبدأ غير جاهز ولا يصبح تشغيلياً بمجرد إدخاله.</p>
        <p>إعداد الفرع يراجع العنوان والمستودع والمدير النشط والمورد والكتالوج والأسعار والمخزون الافتتاحي والصندوق وطرق الدفع وبادئة الفاتورة والضرائب والحسابات والفترة المالية والكاشير واختبار التكامل وبيعاً تجريبياً. سجل الفروع/المستودعات والمبيعات والصندوق والموظفين والطلبات يرتبط بالفرع.</p>
        <ul>
          <li>إنشاء مستودع إضافي داخل الفرع مدعوم؛ ومواقع الرف/الممر/الحاوية متاحة.</li>
          <li>نقل المخزون بين الفروع له موافقة وصرف واستلام وتخصيص دفعات/تكلفة.</li>
          <li>نقل الطلب البصري مسار مستقل عن نقل مخزون الكتالوج.</li>
          <li>الإغلاق/التعطيل لا ينبغي أن يكون حذفاً لسجل فرع له حركات تاريخية؛ لا توجد عملية دمج تاريخي تلقائي موثقة.</li>
          <li>المختبر مربوط بفرع ومحطات عمل؛ المستودع المركزي ككيان مستقل خارج فرع يحتاج تحققاً/توسعة.</li>
        </ul>
        <Evidence><Code>app/(erp)/setup/page.tsx</Code>، <Code>lib/onboarding-readiness.ts</Code>، <Code>Branch</Code>، <Code>Warehouse</Code>، <Code>BranchOperationalConfig</Code>.</Evidence>
      </Section>

      <Section id="customers" number={5} title="العملاء والوصفات الطبية" summary="ملف موحد للمؤسسة، تاريخ العميل، بيانات حساسة ومراجعات الوصفة.">
        <p>ملف العميل يحتوي رقم عميل واسم وهاتف وبريد وعنوان وبلد ومدينة ولغة مفضلة وفرع التسجيل وموظفاً مكلفاً وملاحظات ورصيداً ونقاط ولاء. الطلبات والمبيعات والمواعيد والوصفات والمرتجعات والتأمين والمختبر وسجل التواصل ترتبط به.</p>
        <ul>
          <li>يوجد دمج سجلات عميل مكررة يدوياً بواسطة action، مع نقل السجل المرتبط؛ لم يظهر كشف تكرار آلي موثوق قبل الإنشاء.</li>
          <li>ملف الوصفة يحتفظ OD/OS بصيغة JSON، PD، تاريخ، انتهاء، الطبيب، ملاحظات ومرفق. توجد مراجعات للنسخ القديمة وسجل فتح الوصفة.</li>
          <li>الطلب يحفظ prescription snapshot حتى لا تغيّر مراجعة الوصفة طلباً سابقاً.</li>
          <li>البحث العام يستثني قياسات الوصفة، ويفرض <Code>view_prescriptions</Code> على الصفحة الحساسة.</li>
          <li>سجلات العملاء على مستوى المؤسسة؛ منحة الفرع تضيق ما يعرضه الخادم. لا توجد سياسة احتفاظ/حذف طبي معلنة في الشيفرة التي راجعتها.</li>
          <li>لا يوجد نموذج تأمين صحي متكامل ولا اتصال إلكتروني بالعيادات أو شركات التأمين.</li>
        </ul>
        <Evidence><Code>Customer</Code>، <Code>CustomerPrescription</Code>، <Code>CustomerPrescriptionRevision</Code>، <Code>PrescriptionAccessLog</Code>، <Code>CustomerTimelineEvent</Code>، <Code>mergeCustomerRecordsAction</Code>.</Evidence>
      </Section>

      <Section id="catalog" number={6} title="المنتجات والخدمات والتسعير" summary="الإطارات والعدسات والمتغيرات والسمات ومصفوفة الأسعار.">
        <p>Product يضم SKU وباركود واسم وتصنيف وعلامة تجارية ومورد وتكلفة وسعر وضريبة وصور ومواصفات وحالة. يشمل ProductType وعدسات ومواد/سمات ومتغيرات بمقاسات وألوان وقياسات وباركود ومخزون. حقل <Code>productKind</Code> و<Code>inventoryTracked</Code> يتيحان التمييز التشغيلي بين عنصر مادي وغير مخزني، لكن كل خدمة مستقبلية لا تحصل تلقائياً على دورة أعمال مخصصة.</p>
        <ul>
          <li>الفئات والعلامات التجارية وبيانات الشركة المصنعة وسمات المنتج قابلة للإدارة من الواجهة.</li>
          <li>أرشفة المنتج تحفظ السجلات التاريخية؛ والمتغيرات لها أرصدة مستقلة.</li>
          <li>صور المنتجات اختيارية؛ يلزم التحقق من الإعداد التخزيني قبل اعتمادها للإنتاج.</li>
          <li>الخصم/الضريبة يثبتان على البيع؛ لا تفترض أن تغيير كتالوج لاحق يعدل فاتورة قديمة.</li>
          <li>يدعم التسعير للعدسات قواعد أساسية ومادة وطبقة/إضافات ونطاقات SPH/CYL/ADD مع تكلفة وسعر لكل عين وإصدار منشور.</li>
          <li>المصفوفة الحالية scope واحدة لكل منتج/مورد/عام، والتعديلات تنشر إصداراً فورياً. حقول draft/effective موجودة في DB لكن واجهة الاعتماد/الجدولة المتعددة ليست مكتملة.</li>
          <li>المطابقة المتقدمة لا تثبت تغطية prism/base curve وكل قواعد توافق التركيبات؛ وثّق القاعدة التجارية قبل الاعتماد.</li>
        </ul>
        <div className="optical-guide-callout"><strong>حماية التكلفة:</strong><p>رؤية سعر البيع لا تعني تلقائياً رؤية cost. أكشن التسعير يحجب التكلفة عن الموظف ما لم يملك manage_prices أو view_finances، ويُحفظ snapshot منفصل لطلب العدسة.</p></div>
        <Evidence><Code>Product</Code>، <Code>ProductVariant</Code>، <Code>ProductAttribute</Code>، <Code>lens-pricing.ts</Code>، <Code>lens-pricing-matrices.ts</Code>، <Code>lens-pricing-actions.ts</Code>.</Evidence>
      </Section>

      <Section id="inventory" number={7} title="المخزون والمستودعات" summary="الرصيد الفعلي والمحجوز والمتاح والدفعات والتحويلات والجرد.">
        <DataTable headers={["الكمية", "المعنى في النظام", "ملاحظة"]} rows={[
          ["onHand", "الرصيد المسجل على ميزان منتج/متغير داخل فرع ومستودع.", "يجب مطابقته مع الجرد وحركات الاستلام والصرف."],
          ["reserved", "كمية محجوزة لبيع/طلب لم تُستهلك بعد.", "لا يجوز اعتبارها متاحة لحجز آخر."],
          ["available", "حساب تشغيلي من onHand ناقص reserved مع مراعاة الدفعات الصالحة.", "ليس عموداً مستقلاً دائماً؛ يعتمد على مسار الطلب."],
          ["in transit", "تظهر ضمن حالة وكمية StockTransfer، لا كرصد متاح بمستودع الوجهة.", "لا تعاملها كمخزون مستلم."],
          ["damaged/rejected", "كميات مسجلة على بند أمر الشراء أو discrepancy.", "تظل بحاجة إلى استلام/رفض/تسوية مسجلة."],
        ]} />
        <p>أرصدة المخزون فريدة حسب الفرع والمنتج والمتغير والمستودع. سجل InventoryMovement يسجل السابق والجديد والنوع والسبب والمرجع والتكلفة والدفعة. مسارات الحركة تشمل استلام شراء وبيع ومرتجع وتحويل وتسوية وتالف وفقد وجرد.</p>
        <ul>
          <li>تعديل المخزون يتطلب صلاحية ونطاق فرع/مستودع ونسخة رصيد صحيحة؛ الكتابة تخلق حركة في المعاملة.</li>
          <li>الدفعات لها تاريخ صلاحية وتُصرف FIFO مع استبعاد المنتهي. يمكن شطب دفعة منتهية.</li>
          <li>جرد فعلي يلتقط نسخة balance؛ ترفض التسوية إذا تحرك المخزون منذ اللقطة أو كان سيستهلك محجوزاً/دفعة متتبعة.</li>
          <li>نقل المخزون يدعم اعتماداً وصرفاً واستلاماً جزئياً وتوزيع lot/cost على الوجهة.</li>
          <li>حجز العدسات/الإطار للطلب له سجلات مستقلة، ويستهلك عند بدء إنتاج المختبر في المسار المناسب؛ إلغاء ما قبل الإنتاج يحرر الحجز.</li>
          <li>لا يوجد مخزون فعلي لدى المورد؛ كميات المورد والمهلة معلومات عرض/شراء وليست ضمان توافر لحظي.</li>
          <li>لا تعتبر مواقع الرف ميزان مخزون مستقل: نقل الموقع لا يغير onHand على مستوى المستودع.</li>
        </ul>
        <Evidence><Code>InventoryBalance</Code>، <Code>InventoryMovement</Code>، <Code>InventoryBatch</Code>، <Code>InventoryCount</Code>، <Code>StockTransfer</Code>، <Code>OpticalOrderStockReservation</Code>.</Evidence>
      </Section>

      <Section id="sales" number={8} title="المبيعات والفواتير والتحصيل" summary="الفاتورة ليست قبضاً، والقبض ليس ربحاً.">
        <p>في POS يحسب الخادم السعر والضريبة والخصم ويتحقق من المنتج/المتغير والفرع والمخزون ووسيلة الدفع. يكتب checkout عناصر البيع وحركة المخزون والدفعة والتدقيق ضمن transaction قابلة لإعادة الطلب بأمان عبر idempotency key. الطلب البصري ينشئ فاتورة مرتبطة، ويربط الإيداع/الرصيد بحساب الصندوق/البنك والذمم والقيود عند اكتمال إعداد الحسابات والفترة والصندوق.</p>
        <DataTable headers={["المؤشر", "ما يحسبه الكود الحالي", "ما لا يعنيه"]} rows={[
          ["إجمالي الفاتورة", "Sale.total أو OpticalOrder.total حسب المسار.", "ليس المبلغ المقبوض ولا الربح."],
          ["المحصّل", "دفعات موجبة مسجلة؛ لوحة المبيعات تستثني CUSTOMER_CREDIT من collection النقدي.", "دفعة مقدمة للفاتورة المستقبلية ليست مبيعات إضافية."],
          ["الرصيد", "max(total - paid, 0) ضمن helper/الحالة.", "ليس تقرير أعمار ذمم محاسبي كامل."],
          ["الإرجاع/العكس", "سجل دفع سالب وإشعار دائن/عكس محدد.", "يجب فصل refund عن payment reversal."],
          ["الربح التشغيلي المبسط", "salesRevenue - COGS + otherIncome - operatingExpenses.", "ليس بديلاً عن قائمة دخل مدققة أو قيود كل الاستحقاقات."],
          ["مبيعات الشهر في البطاقة", "تجمع إجمالي الفواتير مع إجمالي CreditNote حسب مصدر لوحة المبيعات.", "يجب فحص إشارة credit note الفعلية قبل وصفها بصافي المبيعات."],
        ]} />
        <ul>
          <li>يدعم دفعاً لاحقاً/مجزأً، دفعات مقدمة وتخصيصها للفاتورة، وربط حساب بنكي، عكس دفع موثق.</li>
          <li>يتطلب فتح فترة مالية وحسابات مهيأة؛ النقد يتطلب جلسة صندوق مفتوحة للفرع.</li>
          <li>تحويلات العملة والـexchange rate تظهر في السجلات، لكن لا تستخدم مجاميع عملات مختلفة دون تحويل ومراجعة.</li>
          <li>إرجاع المنتج مرتبط ببند البيع ويحتاج فحصاً وتحديد ما يمكن إعادته للمخزون.</li>
        </ul>
        <Evidence><Code>checkoutSaleAction</Code>، <Code>recordInvoicePaymentAction</Code>، <Code>lib/finance-metrics.ts</Code>، <Code>app/(erp)/sales-dashboard/page.tsx</Code>، <Code>Sale</Code>، <Code>JournalEntry</Code>.</Evidence>
      </Section>

      <Section id="purchasing" number={9} title="الموردون والمشتريات" summary="طلب الشراء، الاعتماد، الاستلام، الفاتورة والتسديد.">
        <p>سجل المورد يحوي بيانات اتصال وبلد وعملة وشروط دفع ومهلة توريد وتصعيد وتقييمات ورصيداً. أمر الشراء مربوط بمورد وفرع وعملة وسعر صرف وتكاليف landed، وله بنود كمية مطلوبة ومستلمة ومفوترَة ومرفوضة وتالفة. إنشاء الأمر ومراجعته واستلامه عمليات منفصلة بصلاحيات مستقلة.</p>
        <ol>
          <li>إنشاء PO وبنوده والفرع والمورد والتكلفة والموعد المتوقع.</li>
          <li>مراجعة واعتماد أو رفض؛ لا يساوي ذلك استلام البضاعة.</li>
          <li>استلام جزئي/كامل مع الكمية المقبولة والمرفوضة والتالفة، ويمكن تسجيل lot/expiry.</li>
          <li>إنشاء فاتورة مورد على كمية مستلمة غير مفوترة وتسجيل الدفع في دفتر المورد.</li>
          <li>لعدسات الطلب الخاصة، يربط LensProcurementRequirement PO بالعين والطلب والمورد ثم يتحقق من الوصفة/الكمية/العائلة/المصنّع قبل قبولها.</li>
        </ol>
        <p>شراء الإطار للطلب ينتج OpticalFrameProcurementRequest ثم يرتبط بأمر الشراء وبند الاستلام والحجز للطلب. شراء العدسات الخاصة لا يزيد المخزون العام؛ يوثق التكلفة الفعلية ويغذي مسار المختبر. طلبات المورد البديلة وبيانات العرض يمكن إدخالها ضمن عملية التسعير، لكن لا يوجد سجل تقييم مورد آلي متكامل قائم على التسليم الخارجي.</p>
        <p>لا يظهر مسار مكتمل لمرتجع المورد، ولا اتصال مباشر لتأكيد الطلب أو قراءة tracking/availability. مرجع المورد وتاريخ الوعد يدخلها الموظف.</p>
        <Evidence><Code>PurchaseOrder</Code>، <Code>PurchaseOrderItem</Code>، <Code>SupplierInvoice</Code>، <Code>SupplierPayment</Code>، <Code>LensProcurementRequirement</Code>، <Code>createPurchaseOrderAction</Code> و<Code>receivePurchaseOrderAction</Code>.</Evidence>
      </Section>

      <Section id="workflow" number={10} title="دورة الطلب ومحرك سير العمل" summary="أنواع المراحل الفعلية، الأدلة المطلوبة، الاعتماد والتوازي.">
        <div className="optical-guide-callout"><strong>تصحيح العدد:</strong><p>الشفرة تعرف 22 رمز مرحلة مميزاً حالياً: 10 في قائمة standard و15 في hub-spoke مع رموز مشتركة. لذلك رقم 19 في بعض المراجع/الطلب السابق ليس العدد الفعلي الحالي. كما أن مولّد standard ينشئ ORDER_REGISTRATION إضافة إلى رموز قائمته. لا تظهر كل المراحل في كل طلب؛ القالب ومكونات الطلب تحدد المسار.</p></div>
        <DataTable headers={["رمز المرحلة", "الغرض / المسؤول التشغيلي", "شرط/إثبات رئيسي"]} rows={workflowStages.map(([code, label, owner, proof]) => [<Code key={code}>{code}</Code>, <><strong>{label}</strong><br />{owner}</>, proof])} />
        <h3>كيفية حساب الجاهزية</h3>
        <ul>
          <li>لكل مرحلة dependencies محفوظة في snapshot، وstatus وتقييم يشرح السبب المانع؛ حالات النظام تشمل READY وIN_PROGRESS وSUSPENDED وWAITING_EXTERNAL وWAITING_APPROVAL وBLOCKED وREQUIRES_REWORK وCOMPLETED وغيرها.</li>
          <li>أنواع الاعتمادية تشمل اكتمال مرحلة، موافقة، وجود سجل، استلام، تحقق، كمية، وثيقة، تأكيد عميل، دفع، حل مشكلة، شرط أو علاقة اختيارية.</li>
          <li>يحُل المحرك الاعتمادية مقابل سجل فعلي: PO/استلام العدسة/تحققها، وثيقة، طلب التأمين، نتيجة المختبر، الدفعة، تسليم العهدة أو المشكلة.</li>
          <li>العلاقات الاختيارية لا تمنع الخطوة عندما تكون غير مطلوبة. شروط إنشاء القالب تشمل إطاراً وتأميناً وعدسة وإكسسوارات.</li>
          <li>التأمين يمكن أن يبدأ بعد متطلبات الملف/الفرع بالتوازي مع مراحل الإنتاج؛ لا يلزم أن يكون كل المسار طابوراً خطياً.</li>
          <li>المشكلة ذات نطاق TASK أو RESOURCE قد تحجب مورداً/مرحلة ومراحل تعتمد عليه، أما ORDER فتحجب الطلب؛ QUALITY/DELIVERY/FINANCIAL تحجب المراحل المصنفة لذلك النطاق.</li>
          <li>إعادة العمل ترفع دورة التنفيذ وتعيد التحقق؛ الاستثناء الرسمي لا يتم بتغيير status عشوائي بل بطلب موثق وموافقة مخولة.</li>
        </ul>
        <h3>ما المرن وما الثابت</h3>
        <p>القوالب المؤسسية/الفرعية تحفظ revision وسياسات المرحلة، المهلة والتصعيد والقسم/الدور والتعليمات وقائمة الفحص والاعتماديات؛ الطلب يحتفظ snapshot حتى لا يتغير بأثر رجعي. يوجد action لترحيل الطلبات النشطة. لكن الكود يتحقق من الأكواد المعروفة ويحتوي سياسات completion لكل رمز؛ إضافة رمز جديد أو قاعدة مصدر جديدة تتطلب تغيير خادم واختبارات. القالب ليس محرك BPM مفتوحاً بالكامل.</p>
        <h3>مساران مهمان</h3>
        <p><strong>Standard:</strong> تسجيل ← مستندات ← (إطار/عدسة/تأمين/إكسسوارات بحسب الطلب) ← تجميع ← QC ← جاهز ← إشعار ← تسليم.<br />
          <strong>Hub-spoke:</strong> تسجيل ← مستندات ← إرسال من الفرع ← استلام المركز ← (إطار/إرسال مواصفات/شراء عدسات/تحقق) ← مختبر ← تجميع نهائي ← QC ← إعادة للفرع ← استلام ← تسليم؛ والتأمين شرط موازٍ عند الحاجة.</p>
        <div className="optical-guide-callout optical-guide-warning"><strong>فجوة مؤكدة:</strong><p>createHubSpokeWorkflowStages يقبل requiresAccessories لكنه لا ينشئ مرحلة ACCESSORIES. تفعيل هذا الخيار في قالب Hub-spoke لا ينتج checkpoint للإكسسوارات حالياً.</p></div>
        <Evidence><Code>lib/optical-workflow.ts</Code>، <Code>lib/optical-workflow-engine.ts</Code>، <Code>lib/optical-workflow-validation.ts</Code>، <Code>lib/optical-workflow-permissions.ts</Code>، <Code>OpticalOrderWorkflowStage</Code>، <Code>OpticalWorkflowTemplate</Code>.</Evidence>
      </Section>

      <Section id="laboratory" number={11} title="المختبر والقياسات والجودة" summary="وظيفة المختبر، محطات العمل، timers، الوصفة وفحص QC.">
        <p>LabJob مرتبط بطلب بصري وعميل وفرع، وله وصفة/مواصفات محفوظة، قياسات إطار وتركيب، تكلفة وموعد وحالة، أحداث عمل وفحص جودة. يمكن تعريف LabWorkstation متعددة للفرع وLabTimerEntry يربط المهمة بالمحطة والموظف ويقيس الزمن. توجد جلسات عمل لأنواع active work/انتظار خارجي/مادة/عميل.</p>
        <ul>
          <li>مراحل المختبر تمنع التقدم حتى استلام العدسات المطلوبة والتحقق منها في سيناريو التوريد الخاص.</li>
          <li>بدء الإنتاج يستهلك المخزون المحجوز في المسارات المناسبة؛ إلغاء ما بعد الاستهلاك أو الالتزام بالمورد ليس كإلغاء قبل الإنتاج.</li>
          <li>قائمة الفحص تتضمن تحقق الوصفة واليمين/اليسار والعلامات والقص والملاءمة والجودة البصرية/المادية؛ QC الناجح شرط الجاهزية.</li>
          <li>يمكن تمثيل أكثر من محطة ومستخدم؛ المختبر الخارجي لا يظهر كاتصال مستقل أو workflow تبادل API.</li>
          <li>التوقف وانتظار المورد/العميل يمكن تمييزهما في الجلسات؛ وقت المختبر لا يساوي تلقائياً مدة دورة الطلب أو تكلفة أجور محاسبية.</li>
          <li>لا يُثبت دليل الشيفرة وحده معايرة جهاز، قياساً آلياً أو اعتماد مهنياً؛ القياس والإقرار المادي مسؤولية الموظف.</li>
        </ul>
        <Evidence><Code>LabJob</Code>، <Code>LabWorkstation</Code>، <Code>LabTimerEntry</Code>، <Code>OpticalTaskWorkSession</Code>، <Code>hasPassedLaboratoryQualityCheck</Code>.</Evidence>
      </Section>

      <Section id="transport" number={12} title="النقل والعهدة بين الفروع" summary="طلب نقل، إرسال، استلام، رفض وعودة موثقة.">
        <p>نقل الطلب البصري ليس مجرد تغيير branchId. سجل OpticalOrderBranchTransfer يحتفظ بفرع المصدر والوجهة وطالب النقل ومن أرسل ومن استلم والحالة ومرجع الإرسال وملاحظات الاستلام وهوية المستلم/التوقيع، إضافةً إلى إرسال العودة واستلامها. تدعم الواجهة رفع صور استلام النقل.</p>
        <p>الحالات تشمل REQUESTED وDISPATCHED وRECEIVED وRETURN_REQUIRED وRETURN_DISPATCHED وREJECTED وCANCELLED؛ انتقالاتها محددة. لا يسمح بوجود نقل نشط ثانٍ للطلب، ويتطلب إثبات custody موظفاً نشطاً في الفرع المناسب. الأحداث تكتب في سجل عهدة وتدقيق وإشعارات للمدير الوجهة.</p>
        <p>هذه سجلات إثبات بشرية داخلية؛ لا يوجد تعيين ناقل خارجي أو GPS أو إثبات تسليم من شركة courier. تلف الطرد يسجل كحالة/issue ويراجع قبل قبول الاستلام. نقل البضاعة المخزنية له كيان منفصل وخط سير مستقل.</p>
        <Evidence><Code>OpticalOrderBranchTransfer</Code>، <Code>OpticalCustodyEvent</Code>، <Code>optical-branch-transfer-actions.ts</Code>، <Code>/api/optical-order-transfers</Code>.</Evidence>
      </Section>

      <Section id="issues" number={13} title="المشكلات والجودة وإعادة العمل" summary="Issue مستقل عن رفض خطوة، مع نطاق حجب وتحقيق وتصحيح.">
        <p>رفض مرحلة يعني أن الدليل/المنتج لم يجتز نقطة فحص المرحلة؛ المشكلة سجل تحقيق مستقل قد يربط المرحلة والحدث والطلب والمورد والشحنة والموارد والبنود. لها رقم وفئة وشدة وحالة ومبلّغ ومسؤول وسبب جذري وأثر مالي/زمني وتحقيق وإجراء تصحيحي/وقائي وأدلة ومراجع نهائية.</p>
        <ul>
          <li>الدورة تتضمن فتح/فرز/تحقيق/انتظار مورد أو موظف أو عميل/إجراء تصحيحي/إرسال للحل/تحقق مستقل/إغلاق/إعادة فتح.</li>
          <li>إغلاق المشكلة يحتاج تسجيل resolution والتحقق والنتيجة؛ الحالات الطرفية مثل VERIFIED/CLOSED هي التي ترفع الحجب.</li>
          <li>blockScope يحدد الأثر: TASK مرحلة محددة؛ RESOURCE مواردها ومراحلها؛ ORDER الطلب كاملاً؛ QUALITY أو DELIVERY أو FINANCIAL مجموعات إطلاق مختارة.</li>
          <li>عيب حرج متعلق بالجودة/السلامة قد يمنع الإطلاق حتى لو scope أصغر.</li>
          <li>رفض استلام عدسة بمقاس خطأ ينتج قرار REJECTED، سجل issue مرتبط بالعدسة، ومهمة استبدال، ويحفظ المواصفات الأصلية.</li>
          <li>التذاكر العامة لخدمة العميل SupportTicket منفصلة عن OpticalOrderIssue؛ لا تخلط شكوى خدمة مع عدم مطابقة فنية.</li>
        </ul>
        <Evidence><Code>OpticalOrderIssue</Code>، <Code>OpticalIssueCorrectiveAction</Code>، <Code>OpticalOrderIssueEvidence</Code>، <Code>lib/optical-issue-impact.ts</Code>، <Code>reportOpticalOrderIssueAction</Code>.</Evidence>
      </Section>

      <Section id="insurance" number={14} title="التأمين والضمان وخدمة ما بعد البيع" summary="متابعة مطالبة وليست تكاملاً مباشراً مع شركات التأمين.">
        <p>طلب التأمين يسجل الشركة ورقم الوثيقة/العضوية ومرجع المطالبة والحالة والملاحظات والعميل والفرع والبيع/الطلب. يمكن ربطه بمرحلة شرطية في سير الطلب وطباعة ملخص مطالبة. النظام لا يرسل المطالبة إلى شركة التأمين، ولا يخزن نموذج شركة التأمين المصور وفق الوصف التقني الحالي.</p>
        <p>المبالغ المغطاة وقرارات التغطية والخصومات التي تعتمدها شركة التأمين تحتاج إدخالاً موثقاً؛ لا يوجد دليل على تكامل طرف ثالث أو تدفق المطالبة الآلي. الضمان محفوظ ببيانات الطلب وتاريخ انتهاء وملاحظات.</p>
        <p>المرتجع/الضمان يربط بالبيع والبند والطلب الأصلي إن وجد، يمر بطلب ثم فحص، ثم يختار المراجع ما يعاد إلى المخزون، وينشأ credit note/استرداد حسب الصلاحية وطريقة الدفع. لا يظهر نظام إصلاح/استبدال متكامل بقطع ومراحل خدمة مستقل عن تذكرة/مهمة التشغيل.</p>
        <Evidence><Code>InsuranceClaimRequest</Code>، <Code>CustomerReturn</Code>، <Code>CreditNote</Code>، <Code>CustomerReturnItem</Code>، <Code>createInsuranceClaimRequestAction</Code>، <Code>transitionCustomerReturnAction</Code>.</Evidence>
      </Section>

      <Section id="costs" number={15} title="الوقت والتكلفة والمحاسبة" summary="تمييز وقت التنفيذ عن وقت الانتظار والتكلفة المقدرة عن الفعلية.">
        <DataTable headers={["المعلومة", "السجل", "حدود القراءة"]} rows={[
          ["وقت محطة المختبر", "LabTimerEntry: بدأ/توقف/محطة/موظف/ثوانٍ.", "ليس تكاليف أجور آلية ولا أداءً كاملاً للموظف."],
          ["وقت عمل/انتظار مهمة", "OpticalTaskWorkSession مع sessionType وduration.", "بعض أنواع الانتظار تستثنى من active labor؛ يشترط إغلاق الجلسة."],
          ["تكلفة الطلب", "OpticalOrderCostRecord: نوع ومصدر وعملة وصرف وقيمة أساس وتقديرية/فعلية.", "موثوقية كل فئة تعتمد على تسجيل المصدر والـexchange rate."],
          ["تكلفة العدسة", "لقطة السعر/المتوقع ثم عرض المورد والاستلام الفعلي.", "المقارنة estimated مقابل actual ممكنة من records؛ ليست تقرير ربح نهائي موحد."],
          ["المحاسبة", "Chart of accounts، periods، double-entry journals، قواعد ترحيل.", "إقفال الفترة يمنع المسودات؛ لا يعادل قوائم مالية قانونية."],
          ["الصندوق", "CashSession وCashMovement مع opening/count/variance.", "جلسة مفتوحة واحدة لكل فرع حسب قيد DB؛ يلزم عد فعلي عند الإغلاق."],
        ]} />
        <p>المعادلة الموجودة لنتيجة تشغيلية مبسطة هي الإيراد - تكلفة البضاعة المباعة + دخل آخر - المصروفات التشغيلية. التدفق النقدي هو المقبوض والمدفوع فعلياً وتوقيته؛ الربح المحاسبي يعترف بالإيراد والتكلفة حسب الفترة والاستحقاق. لا تعتبر دفعة العميل أو رصيد الصندوق ربحاً.</p>
        <p>يوجد استيراد كشوف بنكية وmatching على الحركات، لكن المطابقة البنكية الكاملة وتسوية كل الحسابات لم تثبت كميزة مكتملة. Recurring finance cron ينشئ مسودة مصروف/تذكيراً ولا يدفع تلقائياً.</p>
        <Evidence><Code>lib/finance-metrics.ts</Code>، <Code>FinanceEntry</Code>، <Code>CashSession</Code>، <Code>JournalEntry</Code>، <Code>OpticalOrderCostRecord</Code>، <Code>render.yaml</Code>.</Evidence>
      </Section>

      <Section id="workspace" number={16} title="مساحة عملي ولوحات التحكم" summary="قائمة مهام الفرع، ترتيب الأولوية، الأوامر، والتوجيه.">
        <p>My Workspace يشترط حساباً مرتبطاً بملف Employee نشط. من دون الربط لا يُحمّل بيانات العميل/الطلب. تظهر الأوامر بحسب نطاق الفرع والصلاحية ورموز المرحلة؛ البحث يدعم رقم الطلب والعميل والفرع والمرحلة وبعض مراجع التوريد والنقل والمختبر. التحميل مُجزأ إلى صفحات محدودة، والقائمة تعطي أولوية لمرحلة جارٍ تنفيذها ثم المتأخرة ثم القريبة.</p>
        <ul>
          <li>يستطيع المشرف تعيين موظف/قسم/دور وموعد؛ الموظف المخول يبدأ/يوقف/يكمل أو يرفض ويدخل ملاحظات وقائمة فحص ودليل.</li>
          <li>المهمة الجاهزة يمكن أن تُحجز/تُclaim بحسب الصلاحية والنطاق؛ اختبر سباق claim على PostgreSQL قبل الاعتماد عليه.</li>
          <li>الإجراء المقيد بسبب معاملة أو صلاحية يعرض سبباً؛ ينبغي الرجوع لتقييم dependencies وليس تعديل الحالة يدوياً.</li>
          <li>يمكن تسجيل دفعة/إشعار/تسليم وعهدة وشراء/إطار/عدسات ومشكلة حسب الدور.</li>
          <li>لا يوجد E2E browser harness موثق لكل الأدوار والموبايل وRTL؛ الواجهة responsive جزئياً لكن لا تعتبرها معتمدة قبل فحص فعلي.</li>
        </ul>
        <Evidence><Code>app/(erp)/my-workspace/page.tsx</Code>، <Code>components/my-workspace.tsx</Code>، <Code>WORKSPACE_QUEUE_META</Code>، <Code>employeeAssignedWorkflowStageWhere</Code>.</Evidence>
      </Section>

      <Section id="notifications" number={17} title="التنبيهات والتصعيد" summary="إشعار داخلي مع حفظ سجل رسمي؛ البريد وSMS غير مهيأين.">
        <p>الإشعارات تسجل للمستخدم ونوع الحدث والفرع والعنوان والرسالة والرابط والمصدر وتاريخ القراءة/الإخفاء. قيد uniqueness يمنع تكرار المستخدم/النوع/المصدر نفسه، مع NotificationPreference حسب نوع الحدث والقناة.</p>
        <ul>
          <li>تظهر إشعارات التعيين وجاهزية/حجب المرحلة وطلب نقل وتأخر المرحلة ومتابعة المورد ضمن التطبيق.</li>
          <li>مجدول optical workflow يعمل كل 15 دقيقة في تعريف Render، ويفحص المراحل المستحقة خلال 24 ساعة والمتأخرة، ويرسل تذكيراً/تصعيداً حسب قالب المرحلة ومدير الفرع.</li>
          <li>قواعد SLA تخزن targetMinutes وpauseSessionTypes وescalationMinutes وrole codes للمهام.</li>
          <li>تنبيه المتصفح يحتاج تفضيل/إذن ومتصفحاً/جلسة نشطة. لا يوجد server push مضمون أو بريد أو SMS مهيأ.</li>
          <li>التنبيه ليس إثباتاً للعمل: سجل stage/issue/transfer/payment هو المرجع الرسمي.</li>
          <li>لا يظهر تصعيد تلقائي شامل لكل حالة خمول مختبر على أساس idleAfterHours؛ بعض الحقول موجودة لكن يلزم اختبار تفعيلها ومقصدها.</li>
        </ul>
        <Evidence><Code>UserNotification</Code>، <Code>NotificationPreference</Code>، <Code>OpticalSlaPolicy</Code>، <Code>app/api/cron/optical-workflow/route.ts</Code>.</Evidence>
      </Section>

      <Section id="reports" number={18} title="التقارير والتحليلات" summary="ما يمكن قراءته من البيانات وحدود الأرقام.">
        <p>توجد تقارير Drill-down للمبيعات والمخزون وفواتير الموردين والمالية والعملاء والمختبر مع تصدير CSV للبيانات المحملة. لوحة المبيعات تفصل إجمالي الفواتير والمدفوعات والاستردادات والعكس والدفعات المقدمة والذمم المتأخرة. لوحة الإدارة تجمع مؤشرات من PostgreSQL ضمن صلاحية ونطاق المستخدم.</p>
        <ul>
          <li>بعض تقارير drill-down تصدر أحدث 2,000 سجل فقط؛ بعض لوحات الإدارة تعتمد عينات حديثة ومحدودة.</li>
          <li>تحليل الإنتاجية/أداء الموظف يفتقد نسبة بعض المبيعات لموظف محدد؛ لا تستخدم إجمالي الفرع كتقييم فردي.</li>
          <li>تكلفة الطلب الفعلية تعتمد على إدخال cost record وفاتورة مورد/استلام وexchange rate. Estimated cost ليس فاتورة مورد مدفوعة.</li>
          <li>تقرير الربح يحتاج مصالحة COGS/مرتجعات/خصم/ضريبة/عملة/مصروفات قبل اعتباره صافي ربح.</li>
          <li>معدل إنجاز المراحل والمختبر/المورد/المشكلات قابل للاشتقاق من timestamps والأحداث، لكن التقرير التنفيذي الكامل لهذه المؤشرات يحتاج تحقق/توسعة.</li>
        </ul>
        <Evidence><Code>ManagementReportsWorkspace</Code>، <Code>ManagementAnalyticsDashboard</Code>، <Code>sales-dashboard/page.tsx</Code>، <Code>OpticalOrderWorkflowEvent</Code>.</Evidence>
      </Section>

      <Section id="security" number={19} title="الأمان والملفات والنسخ الاحتياطي" summary="حدود الحماية المثبتة وما يجب حمايته تشغيلياً.">
        <DataTable headers={["المجال", "المطبق", "النقص/حدود الإثبات"]} rows={[
          ["كلمات المرور والجلسات", "bcrypt؛ session token عشوائي وhash في DB؛ cookie HttpOnly/SameSite/Lax/Secure بالإنتاج؛ انتهاء 12 ساعة وإبطال.", "لا يظهر MFA أو login throttling ضمن loginAction."],
          ["تفعيل الحساب", "دعوة ورمز hash أحادي الاستعمال 48 ساعة؛ reset ساعة وإبطال الجلسات بعد التغيير.", "روابط التفعيل لا ترسل بالبريد تلقائياً؛ توزع عبر قناة معتمدة."],
          ["الصلاحيات والنطاق", "فحوص server-side على الدور/permission والمؤسسة والفرع؛ overrides؛ عزل branch query.", "لا تعتبر إخفاء sidebar حماية؛ اختبر endpoints مباشرة عند كل إصدار."],
          ["سجل التدقيق", "أحداث حساسة تسجل؛ migration تضيف منع UPDATE/DELETE الاعتيادي على AuditLog.", "DB owner/DDL يستطيع تغيير trigger؛ قواعد بيانات/backup ضمن trust boundary."],
          ["مستند workflow", "PDF/JPEG/PNG/WebP، تحقق signature/content، حد 10MB، sha256، تنزيل خاص بفحص branch/assignment.", "تخزين filesystem؛ يلزم عزل المجلد وقرص دائم ونسخة احتياطية."],
          ["النسخ والاستعادة", "هناك runbook للنسخ والاستعادة.", "لم يُنفذ اختبار استعادة production ضمن فحص المستودع؛ cron/db ليست بديلاً للنسخ."],
          ["خصوصية طبية", "الوصفة خارج global search ولها view permission وaccess log.", "لا توجد في المواد المفحوصة سياسة retention أو تشفير حقول مفصل على مستوى التطبيق."],
        ]} />
        <p>لا يمكن إثبات عزل شبكة الإنتاج أو جدار الحماية أو تدوير الأسرار أو مراقبة logs من كود التطبيق وحده. تخزين الصور في disk دائم داخل خدمة اختبار Render ليس إعداد إنتاج موصى به لقاعدة البيانات والملفات معاً؛ توثيق المشروع يوصي بقاعدة managed للإنتاج.</p>
        <Evidence><Code>SECURITY.md</Code>، <Code>docs/production-backup-recovery.md</Code>، <Code>lib/auth.ts</Code>، <Code>optical-workflow-document-storage.ts</Code>، <Code>AuditLog</Code>.</Evidence>
      </Section>

      <Section id="scale" number={20} title="المرونة والتوسع" summary="إعداد مقابل تطوير، مع أثر النموذج الحالي.">
        <DataTable headers={["السيناريو", "الحالة الراهنة", "التغيير اللازم"]} rows={expansionScenarios.map(([scenario, status, effort]) => [scenario, status, effort])} />
        <p>المؤسسة والفروع والمستودعات والأدوار ومصفوفة الصلاحيات وسجل الموردين/المنتجات ديناميكية بالبيانات. لكن عمليات جديدة جذرياً (مرحلة فنية جديدة، مختبر خارجي متكامل، عمل على موقعين لنفس الموظف، موافقات تأمين آلية) تحتاج تغييراً متعمداً في المجال والـserver actions والواجهات والاختبارات، لا مجرد إضافة صف إعداد.</p>
      </Section>

      <Section id="risks" number={21} title="المخاطر ونقاط الضعف" summary="أدلة مؤكدة منفصلة عن مخاطر التشغيل المحتملة.">
        <p className="optical-guide-note">التصنيف يصف أولوية الإغلاق المقترحة، وليس إثبات وقوع حادث. «مؤكد» يعني أن الحد/النقص ظاهر في المصدر؛ «مخاطر تشغيلية» تحتاج تأكيداً في بيئة الشركة.</p>
        <DataTable headers={["الأولوية", "الدليل/الفجوة", "الأثر المحتمل", "التخفيف"]} rows={riskRows.map(([severity, evidence, impact, remediation]) => [severity, evidence, impact, remediation])} />
        <ul>
          <li><strong>مخاطر نظرية تحتاج تحقق:</strong> فقد إنترنت/انقطاع PostgreSQL، تغير قيود الضرائب المحلية، نسخ احتياطية معطوبة، تضارب قيود المؤسسة، استخدام كلمة مرور ضعيفة. ليست نتائج اختبار production.</li>
          <li><strong>مؤكد من الكود:</strong> لا offline checkout؛ session account واحدة لموظف واحد/فرع واحد؛ لا بريد أو API ناقل؛ حدود التصدير؛ القوالب محددة الرموز؛ ACCESSORIES لا يولد في hub-spoke.</li>
        </ul>
      </Section>

      <Section id="scenarios" number={22} title="نتائج السيناريوهات الواقعية" summary="القدرة المبرمجة ليست بديلاً عن تشغيل اختبار تكاملي.">
        <DataTable headers={["الحالة", "المتاح في الكود", "الحكم/ما يحتاج إثباتاً"]} rows={scenarioRows.map(([scenario, implemented, result]) => [scenario, implemented, result])} />
        <p className="optical-guide-note">هذه مراجعة static code وليست تنفيذ معاملات على بيانات الشركة. اختبارات PostgreSQL لا تعمل إلا على قاعدة اختبار مخصصة عبر TEST_DATABASE_URL، واسمها يجب أن يتضمن test في بعض suites.</p>
      </Section>

      <Section id="coverage" number={23} title="خريطة التغطية الوظيفية" summary="الوحدات الموجودة وحالتها وأدلة الواجهة والخادم والبيانات.">
        <div className="optical-guide-status-legend">
          <span>مكتملة = تدفق بيانات/خادم أساسي موجود</span>
          <span>جزئية = أساس موجود مع حدود موضحة</span>
          <span>ليست اعتماداً إنتاجياً = تحتاج تكامل/اختبار أو مزود خارجي</span>
        </div>
        <DataTable headers={["الوحدة", "الحالة الواقعية", "المكان في النظام", "دليل تقني"]} rows={modules.map(({ name, status, route, evidence }) => [name, status, <Code key={`${name}-route`}>{route}</Code>, <Code key={`${name}-evidence`}>{evidence}</Code>])} />
        <p>الوحدات ذات واجهة متخصصة تمر غالباً من <Code>app/(erp)/[module]/page.tsx</Code> وتستخدم Workspace component لكل مجال. المسارات المعروضة روابط تطبيق، أما أسماء الملف/النموذج/الإجراء فهي أدلة المصدر المطور.</p>
      </Section>

      <Section id="roadmap" number={24} title="التوصيات وخارطة الطريق" summary="إغلاق مخاطر التشغيل ثم تحسينات حسب قيمة العمل.">
        <DataTable headers={["المرحلة", "الأعمال المقترحة", "التعقيد/الاعتماد"]} rows={roadmap.map(([phase, action, effort]) => [phase, action, effort])} />
        <h3>بوابة قبل الإنتاج</h3>
        <ol>
          <li>قاعدة PostgreSQL اختبارية معزولة ومهاجرة؛ شغّل suites الخاصة بالتزامن والموافقات والاستلام والعهدة، ولا تستخدم قاعدة الإنتاج للاختبار.</li>
          <li>اختبر backup/restore للبيانات والملفات، واحتفظ بنسخ منفصلة عن الخادم.</li>
          <li>نشر staging مع تخزين خاص دائم، CRON_SECRET وURLs صحيحة، وتشغيل سيناريو من إنشاء طلب حتى التسليم/الإرجاع.</li>
          <li>راجع كل دور بمستخدم تجريبي، وافحص الرفض الخادمي عبر الطلب المباشر وتأكد أن الصلاحية أقل ما يلزم.</li>
          <li>حل فجوات المالية/العملة/الإشعارات التي قد تؤثر في قرار التشغيل، وثق صلاحية المالك لكل عملية.</li>
        </ol>
        <div className="optical-guide-callout"><strong>لا تحتاج إعادة بناء شاملة.</strong><p>المسار الأقل مخاطرة هو إغلاق الاختبارات والنسخ الاحتياطية والتخزين أولاً، ثم إصلاح الفجوات المحددة، وبعدها توسعة المحرك حيث يوجد متطلب تجاري موثق.</p></div>
      </Section>

      <Section id="questions" number={25} title="حدود الفحص والأسئلة التي تحتاج إجابة" summary="ما لا يستطيع المستودع وحده حسمه والمراجع القابلة للتحقق.">
        <h3>أسئلة للمالك ومديري التشغيل</h3>
        <ul>
          <li>ما الترتيب الحقيقي المعتمد لمراحل العمل في كل فرع، وما المقصود تحديداً بالـ19 مرحلة القديمة؟</li>
          <li>أي الفروع هي مراكز/فروع تابعة، وهل النقل يحتاج توقيعاً أو صوراً إلزامية أو ناقلاً معتمداً؟</li>
          <li>من يحق له اعتماد مشتريات/استلامات/استردادات، وهل المطلوب منع الشخص نفسه من الإنشاء والاعتماد؟</li>
          <li>ما السياسة القانونية لبيانات الوصفة والصور: الاحتفاظ، الحذف، الإخفاء، والموافقة؟</li>
          <li>ما طريقة احتساب الضريبة والتأمين والخصم والتكلفة والربح حسب قوانين البلد؟ ما العملة الأساسية لكل فرع؟</li>
          <li>هل الإطار/العدسة الخاصة تضاف للمخزون العام أم تبقى مباشرة للطلب؟ ما قائمة الموردين البديلة وموافقة السعر؟</li>
          <li>ما أهداف SLA الحقيقية لكل مرحلة ومتى يتوقف المؤقت؟ من يستقبل التصعيد عند الغياب؟</li>
          <li>ما مزود البريد/SMS/التأمين/الشحن/التخزين والنسخ الاحتياطي المعتمد؟</li>
          <li>ما أرقام وفترات قاعدة الإنتاج الحالية وهل اجتازت migration وrestore؟ لم نفحصها هنا.</li>
        </ul>
        <h3>أهم الملفات والمراجع داخل المشروع</h3>
        <div className="optical-guide-reference-grid">
          <article><Database /><strong>البيانات</strong><span>prisma/schema.prisma وprisma/migrations/*</span></article>
          <article><ShieldCheck /><strong>الدخول والصلاحيات</strong><span>lib/auth.ts، lib/permission-overrides.ts، app/user-admin-actions.ts</span></article>
          <article><Workflow /><strong>الطلب</strong><span>app/optical-sales-actions.ts، lib/optical-workflow*.ts، optical-branch-transfer-actions.ts</span></article>
          <article><Boxes /><strong>المخزون والشراء</strong><span>app/actions.ts، app/advanced-operations-actions.ts، lib/inventory-batches.ts</span></article>
          <article><Landmark /><strong>الفواتير والمالية</strong><span>app/invoice-actions.ts، app/optical-accounting-actions.ts، lib/finance-metrics.ts</span></article>
          <article><FileText /><strong>التشغيل والنشر</strong><span>README.md، ARCHITECTURE.md، API_DOCUMENTATION.md، SECURITY.md، render.yaml</span></article>
        </div>
        <p className="optical-guide-note">لم تُقرأ أسرار .env، ولم تُنفذ migrations أو تغييرات سجلات، ولم يُجر اتصال بقاعدة بيانات production أو اختبار خارجي ضمن إعداد هذا الدليل.</p>
      </Section>

      <footer className="optical-guide-footer">
        <BadgeCheck size={17} />
        <span>هذا الدليل يشرح الحالة المرصودة في مصدر المشروع. راجع الإعداد الفعلي للأدوار والفرع والقالب قبل كل قرار تشغيلي.</span>
        <Link href="/setup">فتح إعداد النظام</Link>
      </footer>
    </main>
  );
}
