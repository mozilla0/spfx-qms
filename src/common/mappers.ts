/** Mapper für REST-Rohdaten – ohne SPFx-Abhängigkeiten (auch in Tests nutzbar). */
import { IQmsLookup, IQmsPerson } from './models';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type RawItem = Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

export function toLookup(value: RawItem | undefined): IQmsLookup | undefined {
  return value && value.Id ? { id: value.Id, title: value.Title } : undefined;
}

export function toPerson(value: RawItem | undefined): IQmsPerson | undefined {
  return value && value.Id ? { id: value.Id, title: value.Title, email: value.EMail || undefined } : undefined;
}

export function toDate(value: string | undefined): Date | undefined {
  return value ? new Date(value) : undefined;
}
