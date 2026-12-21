import Link from "next/link";
import { LocalizedText } from "@/components/language-provider";

export default function UnauthorizedPage() {
  return (
    <main style={{minHeight:"100vh",display:"grid",placeItems:"center",background:"#f4f7fb"}}>
      <section style={{width:"min(480px,calc(100% - 32px))",background:"white",border:"1px solid #e4eaf1",borderRadius:14,padding:34,textAlign:"center"}}>
        <div className="brand-mark" style={{margin:"0 auto",background:"#fee8e6",color:"#b44b43",borderColor:"#f2c4bf"}}>403</div>
        <h1 style={{marginBottom:8}}><LocalizedText>Access restricted</LocalizedText></h1><p style={{color:"#7b8c9b",lineHeight:1.6}}><LocalizedText>Your account does not have permission to view this resource or branch.</LocalizedText></p><Link className="primary-button" style={{textDecoration:"none",justifyContent:"center",margin:"18px auto 0",width:170}} href="/dashboard"><LocalizedText>Return to dashboard</LocalizedText></Link>
      </section>
    </main>
  );
}
