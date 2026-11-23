// Must analyze CLEAN: the names the hostile-text fixture really declares (HG-5). The Dart gate
// generates the fixture (`test/dart/hostile-text.ts`) into `package:dc/hostile/` and analyzes this file
// with it. `negative/*.dart` call the names the fixture's hostile text tries to inject and must fail.
import 'package:dc/hostile/main.dart';

void main() {
  // One doc comment per line terminator.
  documentedLF();
  documentedCR();
  documentedCRLF();
  documentedLS();
  documentedPS();

  // Quoted and numeric member names keep their sanitised Dart names; the bound keys are in the `@JS`
  // strings (`runtime/` proves them under dart2js).
  final num quote = quoted.JS$q_uote;
  final num dollar = quoted.JS$$dollar;
  final num hex = quoted.JS$0x10;
  final num scientific = quoted.JS$1e3;
  final num plain = quoted.JS$plain;
  QuotedClass().JS$meth_od(1);
  final num staticMember = QuotedClass_JS$st_atic;
  final Object separators = ConstMode.Separators;
  final Object newline = ConstMode.Newline;
  final String enumMember = Mode_JS$A_q;

  // Keys package:js cannot express (a dot, a comma, none; a static or enum name that is not an identifier) are
  // read through js_util with the same Dart names (HD-26).
  final num dotted = quoted.JS$dot_ted;
  final num comma = quoted.JS$com_ma;
  final num emptyKey = quoted.JS$binding;
  quoted.JS$dot_ted = 1;
  final num instanceMethod = QuotedClass().JS$inst_dotted(1);
  final num staticDotted = QuotedClass_JS$s_dotted;
  QuotedClass_JS$static_method();

  // Export aliases: the declaration under its second public names.
  exported();
  final num value = exportedValue;
  final num simple = JS$simple_alias;

  // Degraded and support types.
  constrained<String>('x');
  unionOf(1);

  print([quote, dollar, hex, scientific, plain, staticMember, separators, newline, enumMember, value, simple]);
  print([dotted, comma, emptyKey, instanceMethod, staticDotted]);
}
