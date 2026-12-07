import type { IdentityRecord } from './directory';
import type { z } from 'zod';import type { locationSchema } from './schema';
export type Location=z.infer<typeof locationSchema>;
export type Profile={schemaVersion:1;mode:'STUB';directoryVersion:string;identity:IdentityRecord;selectedGstin?:string;businessName?:string;partners:{pan:string;name:string;dob:string}[];location?:Location;funding?:{purpose:string;requestedAmount:string;ccStatus:'NONE'|'EXISTING'|'UNKNOWN';limit:string|null;outstanding:string|null};affirmedAt?:string};
