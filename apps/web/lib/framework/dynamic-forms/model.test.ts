import { expect, it } from "vitest";
import { parseMeasurements, type FieldDefinition } from "./model";

const rooms:FieldDefinition={id:"rooms",name:"Rooms cleaned",kind:"Integer",unit:"rooms",minimum:0,maximum:50,options:[],required:true};
const approved:FieldDefinition={id:"inspection",name:"Inspection passed",kind:"Boolean",unit:"",minimum:null,maximum:null,options:[],required:true};

it("captures tenant-defined measurements including zero and false",()=>{
  const form=new FormData();
  form.set("field:rooms","0");
  form.set("field:inspection","false");
  form.set("field:foreign","99");
  expect(parseMeasurements(form,[rooms,approved])).toEqual({rooms:0,inspection:false});
});

it("validates required fields, numeric kinds, range and choices",()=>{
  const form=new FormData();
  expect(()=>parseMeasurements(form,[rooms])).toThrow("Rooms cleaned");
  form.set("field:rooms","2.5");
  expect(()=>parseMeasurements(form,[rooms])).toThrow();
  form.set("field:rooms","51");
  expect(()=>parseMeasurements(form,[rooms])).toThrow();
  form.set("field:rooms","25");
  expect(parseMeasurements(form,[rooms])).toEqual({rooms:25});
  form.set("field:rooms","unknown");
  expect(()=>parseMeasurements(form,[{...rooms,kind:"Choice",options:["A","B"]}])).toThrow();
});

it("stores percentages as numbers on a 0–100 scale and enforces tighter bounds", () => {
  const field: FieldDefinition = { ...rooms, kind: "Percentage", unit: "%", minimum: null, maximum: null };
  const form = new FormData();
  for (const value of ["0", "32.5", "100"]) {
    form.set("field:rooms", value);
    expect(parseMeasurements(form, [field])).toEqual({ rooms: Number(value) });
  }
  for (const value of ["-0.1", "100.1", "32%", "Infinity"]) {
    form.set("field:rooms", value);
    expect(() => parseMeasurements(form, [field])).toThrow();
  }
  form.set("field:rooms", "32.5");
  expect(() => parseMeasurements(form, [{ ...field, maximum: 30 }])).toThrow();
});

it("accepts the original reading once and preserves locked values including zero on updates", () => {
  const form = new FormData();
  const locked = { ...rooms, editable: false };
  form.set("field:rooms", "7");
  expect(parseMeasurements(form, [locked])).toEqual({ rooms: 7 });
  expect(parseMeasurements(form, [locked], { rooms: 0 })).toEqual({ rooms: 0 });
  expect(parseMeasurements(form, [rooms], { rooms: 0 })).toEqual({ rooms: 7 });
});

it.each([
  ["Time", "23:59", "24:00"],
  ["Date and time", "2028-02-29T07:15", "2027-02-29T07:15"],
  ["Multiline text", "One\nTwo", "x".repeat(1001)],
  ["Phone", "077 123 4567", "unknown"],
  ["Email", "worker@example.com", "worker@"],
] as const)("validates %s and preserves its text", (kind, valid, invalid) => {
  const field = { ...rooms, kind };
  const form = new FormData();
  form.set("field:rooms", valid);
  expect(parseMeasurements(form, [field])).toEqual({ rooms: valid });
  form.set("field:rooms", invalid);
  expect(() => parseMeasurements(form, [field])).toThrow();
});
