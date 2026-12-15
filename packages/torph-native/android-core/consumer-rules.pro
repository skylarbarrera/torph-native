# Shipped in the AAR (proguard.txt) and applied to apps that minify with R8.
# libtorphcore.so exports Java_torph_core_<Class>_<method> symbols, which the runtime finds by the
# Kotlin class and method names: keep the classes that declare native methods, and those methods,
# unrenamed (and the types in their signatures).
-keepclasseswithmembernames,includedescriptorclasses class torph.core.** {
    native <methods>;
}

# Looked up by name from JNI_OnLoad for word and grapheme breaks.
-keep class torph.core.TorphBreaks {
    public static int[] boundaries(java.lang.String, boolean, java.lang.String);
}
