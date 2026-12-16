# Applied to apps that minify with R8 (the AAR's proguard.txt).
# libtorphnative.so exports Java_com_margelo_nitro_torphnative_<Class>_<method> symbols, which the
# runtime finds by the Kotlin class and method names: keep those classes and native methods unrenamed.
-keepclasseswithmembernames,includedescriptorclasses class com.margelo.nitro.torphnative.** {
    native <methods>;
}
