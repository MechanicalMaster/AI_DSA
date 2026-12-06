"use client";
import { usePathname } from "next/navigation";
import { PanelsTopLeft, UsersRound, ListChecks, House, ChevronRight, Menu, X } from "lucide-react";
import { useEffect,useState } from "react";
export function ShellNavigation({admin}:{admin:boolean}) {
 const path=usePathname(),[open,setOpen]=useState(false);
 useEffect(()=>setOpen(false),[path]);
 const items=[{href:"/applications",label:"Applications",icon:PanelsTopLeft},...(admin?[{href:"/leads",label:"Leads",icon:UsersRound}]:[]),{href:"/credit",label:"Credit queries",icon:ListChecks},{href:"/",label:"Account",icon:House}];
 return <><button type="button" className="mobile-menu" aria-label={open?"Close navigation":"Open navigation"} aria-expanded={open} aria-controls="staff-navigation" onClick={()=>setOpen(!open)}>{open?<X size={18}/>:<Menu size={18}/>}</button><nav id="staff-navigation" className={open?"staff-nav is-open":"staff-nav"} aria-label="Main">{items.map(({href,label,icon:Icon})=><a key={href} href={href} aria-current={(href==="/"?path==="/":path.startsWith(href))?"page":undefined}><Icon size={17} aria-hidden="true"/>{label}</a>)}</nav></>;
}
export function Breadcrumbs(){const path=usePathname(),parts=path.split("/").filter(Boolean),root=parts[0];return <nav aria-label="Breadcrumb" className="breadcrumbs"><a href="/applications">Workspace</a><ChevronRight size={13} aria-hidden="true"/><span>{root==="applications"?"Applications":root==="leads"?"Leads":root==="credit"?"Credit queries":root==="documents"?"Source evidence":"Account"}</span>{parts.length>1&&<><ChevronRight size={13} aria-hidden="true"/><span aria-current="page">{parts[2]?({financials:"Financials",credit:"Credit review",policy:"Lender matching",cam:"CAM",invitation:"Invitation"}[parts[2]]??"Evidence"):"Record detail"}</span></>}</nav>;}
export function CaseNavigation({id}:{id:string}){const path=usePathname();const root="/applications/"+id;return <nav className="case-tabs" aria-label="Application workspace"><a href={root} aria-current={path===root?"page":undefined}>Overview</a><a href={root+"#documents"}>Documents</a>{[["financials","Financials"],["credit","Credit review"],["policy","Lender matching"],["cam","CAM"]].map(([slug,label])=><a key={slug} href={root+"/"+slug} aria-current={path===root+"/"+slug?"page":undefined}>{label}</a>)}</nav>;}
