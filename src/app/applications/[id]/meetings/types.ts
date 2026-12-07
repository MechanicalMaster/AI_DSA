import type { Suggestion } from "../../../../domain/meetings/questions";
export type Meeting={id:string;title:string;purpose:string;location:string;status:string;version:number;scheduled_start:string;scheduled_end:string;merchant_confirmed:boolean};
export type Entry={id:string;kind:string;body:string;created_at:string;offset_ms?:number|null;capture_id?:string|null;author?:string|null;capture_mode?:string|null};
export type Capture={id:string;status:string;mode:string;language:string;controller_ready:boolean;expires_at:string;issue:string|null;consent_note?:string;consent_version?:string;retention_consent?:boolean};
export type MeetingData={applicationVersion:number;editable:boolean;liveAvailable:boolean;meeting:Meeting;entries:Entry[];tasks:{id:string;title:string;due_at:string;status:string;version:number}[];capture:Capture|null;questions:Suggestion[];facts:{occurred_at:string;payload:{field:string;value:string;entryId:string;factId:string;reason:string}}[]};
