import { CORE_NAMES } from "../packagejs/library";

/**
 * Every public top-level name `dart:js_interop` exports (Dart 3.13). A
 * generated library imports `dart:js_interop` whole, because its members need
 * the conversion extensions (`toJS`, `toDart`) in scope; any other import that
 * would bring one of these names in unprefixed would make it ambiguous, so the
 * backend's `LibraryPlan` treats them as taken and qualifies such an import.
 */
export const JS_INTEROP_NAMES: readonly string[] = [
  "BoolToJSBoolean", "ByteBufferToJSArrayBuffer", "ByteDataToJSDataView", "DoubleToJSNumber",
  "ExternalDartReference", "ExternalDartReferenceToObject", "Float32ListToJSFloat32Array",
  "Float64ListToJSFloat64Array", "FunctionToJSExportedDartFunction", "FutureOfJSAnyToJSPromise",
  "FutureOfVoidToJSPromise", "Int16ListToJSInt16Array", "Int32ListToJSInt32Array", "Int8ListToJSInt8Array",
  "IterableToJSIterable", "IteratorToJSIterator", "JS", "JSAny", "JSAnyOperatorExtension",
  "JSAnyUtilityExtension", "JSArray", "JSArrayBuffer", "JSArrayBufferToByteBuffer", "JSArrayToList",
  "JSBigInt", "JSBoolean", "JSBooleanToBool", "JSBoxedDartObject", "JSBoxedDartObjectToObject",
  "JSDataView", "JSDataViewToByteData", "JSExport", "JSExportedDartFunction",
  "JSExportedDartFunctionToFunction", "JSFloat32Array", "JSFloat32ArrayToFloat32List", "JSFloat64Array",
  "JSFloat64ArrayToFloat64List", "JSFunction", "JSFunctionUtilExtension", "JSInt16Array",
  "JSInt16ArrayToInt16List", "JSInt32Array", "JSInt32ArrayToInt32List", "JSInt8Array",
  "JSInt8ArrayToInt8List", "JSIterable", "JSIterableProtocol", "JSIterableToIterable", "JSIterator",
  "JSIteratorProtocol", "JSIteratorResult", "JSIteratorToIterator", "JSNumber", "JSNumberToNumber",
  "JSObject", "JSPromise", "JSPromiseToFuture", "JSString", "JSStringToString", "JSSymbol", "JSTypedArray",
  "JSUint16Array", "JSUint16ArrayToUint16List", "JSUint32Array", "JSUint32ArrayToUint32List",
  "JSUint8Array", "JSUint8ArrayToUint8List", "JSUint8ClampedArray", "JSUint8ClampedArrayToUint8ClampedList",
  "JSVoid", "ListToJSArray", "NullRejectionException", "NullableObjectUtilExtension",
  "NullableUndefineableJSAnyExtension", "NumToJSExtension", "ObjectToExternalDartReference",
  "ObjectToJSBoxedDartObject", "StringToJSString", "Uint16ListToJSUint16Array", "Uint32ListToJSUint32Array",
  "Uint8ClampedListToJSUint8ClampedArray", "Uint8ListToJSUint8Array", "anonymous", "createJSInteropWrapper",
  "globalContext", "importModule", "jsIdentical", "staticInterop",
];

/** The extensions `dart:js_interop_unsafe` exports, imported whole when a member binds through it. */
export const JS_INTEROP_UNSAFE_NAMES: readonly string[] = ["JSFunctionUnsafeUtilExtension", "JSObjectUnsafeUtilExtension"];

/** The names the `dart:js_interop` backend's libraries rely on unqualified. */
export const JS_INTEROP_CORE_NAMES: ReadonlySet<string> = new Set([
  ...CORE_NAMES,
  ...JS_INTEROP_NAMES,
  ...JS_INTEROP_UNSAFE_NAMES,
]);
