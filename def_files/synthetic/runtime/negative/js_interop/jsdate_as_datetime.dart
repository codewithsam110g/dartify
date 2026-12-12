// The dart:js_interop output (`--target js_interop`, D-06): unknown arguments are `JSAny?`, so the calls pass `.toJS`.
// Must FAIL analysis: a JavaScript Date is a JSDate, not a DateTime (CA-01,
// HD-24). Each line is one mistake the old DateTime mapping let through.
import 'package:dc/js_interop/runtime/probe.dart';

DateTime take(DateTime value) => value;

void main() {
  DateTime assigned = epoch(0); // INVALID_ASSIGNMENT
  take(epoch(0)); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  dateInfo(DateTime.now()); // ARGUMENT_TYPE_NOT_ASSIGNABLE
  print(epoch(0).year); // UNDEFINED_GETTER: the ES surface is behind toDateTime()
  print(assigned);
}
