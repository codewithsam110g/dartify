// Shapes found in real packages that dart:js_interop rejects unless the
// bindings account for them (D-34; docs/v2-real-packages.md). Each block names
// the package it comes from. Global names: the runtime probe (probe.js)
// defines them.

import { Node as KonvaNode } from "./node";
import { Thing as OtherThing } from "./static";
import { Howl as LocalHowl } from "./main";

// konva: an import prefix (`node`) a member and a parameter of the same name
// would shadow.
export declare class Node {
  constructor(node: KonvaNode);
  node: KonvaNode;
}

// ol: an import prefix that would be the built-in identifier `static`.
export declare class Thing {
  constructor();
  other: OtherThing;
}

// pixi: an interface extending `Partial` of a class that implements it.
export interface StyleOptions extends Partial<Style> {
  scale?: number;
}
export declare class Style implements StyleOptions {
  constructor(options?: StyleOptions);
  scale: number;
  color: string;
}

// pixi: read-only class members whose supertypes have setters of other types.
export interface Element {
  size: number;
  quad: boolean;
  name: string;
}
export declare class Sprite implements Element {
  constructor();
  readonly size = 4;
  readonly quad = true;
  get name(): string;
}

// pixi: two supertypes with different declarations of one member.
export interface Sized {
  width: number;
}
export interface Wide {
  width: number;
}
export declare class Panel implements Sized, Wide {
  constructor();
  get width(): number;
}
export declare class SubPanel extends Panel implements Sized, Wide {
  constructor();
}

// pixi: a DOM event subclass whose project supertype already is a DOM event
// and redeclares DOM members.
export interface FedTarget {
  id: string;
}
export interface FedEvent extends UIEvent {
  readonly bubbles: boolean;
  target: FedTarget | null;
}
export interface FedMouseEvent extends FedEvent, MouseEvent {
  global: number;
}

// pixi: one generic interface reached with two sets of type arguments.
export interface Owner<T> {
  data: T;
}
export declare class Base implements Owner<any> {
  constructor();
  data: any;
}
export declare class View<D> extends Base implements Owner<D> {
  constructor();
}

// chart.js, ol, maplibre: type arguments TypeScript accepts structurally for a
// named bound.
export interface Shape {
  kind: string;
}
export declare class Holder<T extends Shape> {
  constructor(item: T);
  item: T;
}
export declare class Circles extends Holder<{ kind: string; r: number }> {
  constructor(item: { kind: string; r: number });
}
export declare function keep<T extends Shape>(item: T): T;

// d3: a call signature over a union typedef; jquery: one returning `Event & T`.
export type NumberValue = number | { valueOf(): number };
export interface Scale {
  (value: NumberValue): number | undefined;
  domain(): number[];
}
export declare const scale: Scale;
export type Label = string;
export interface Labeller {
  (value: Label): Label;
  calls: number;
}
export declare const labeller: Labeller;
export interface Trigger {
  <T extends object>(type: string, props?: T): Event & T;
  calls: number;
}
export declare const trigger: Trigger;

// howler: a global interface of a module class's name, extending that class.
export declare class Howl {
  constructor(src: string);
  play(): number;
}
declare global {
  interface Howl extends LocalHowl {}
  var Howl: typeof LocalHowl;
}
