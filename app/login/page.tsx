import { LoginForm } from "@/components/login-form";
import { LocalizedText } from "@/components/language-provider";

export default function LoginPage() {
  return (
    <main className="login-page">
      <section className="login-brand">
        <div className="brand"><div className="brand-mark">LO</div><div><div className="brand-name">LOQMAN OPTIQUE</div><div className="brand-sub">ENTERPRISE ERP</div></div></div>
        <div className="login-copy"><h1><LocalizedText>One platform.</LocalizedText><br/><LocalizedText>Every optical operation.</LocalizedText></h1><p><LocalizedText>Manage branches, inventory, prescriptions, laboratory orders, finance and customer care from one secure workspace.</LocalizedText></p></div>
        <div className="login-footer"><LocalizedText>Secure workspace · Organization-scoped access · Audited operations</LocalizedText></div>
      </section>
      <section className="login-form-side"><LoginForm/></section>
    </main>
  );
}
