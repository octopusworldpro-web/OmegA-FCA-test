#include <jni.h>
#include <node.h>

#include <cstdlib>
#include <string>
#include <sys/stat.h>
#include <unistd.h>
#include <vector>

extern "C" JNIEXPORT jint JNICALL
Java_com_omega_messenger_NodeRuntime_startNode(
    JNIEnv *env,
    jobject /* thiz */,
    jstring script_path,
    jstring data_directory) {
    const char *script_chars = env->GetStringUTFChars(script_path, nullptr);
    const char *data_chars = env->GetStringUTFChars(data_directory, nullptr);
    if (script_chars == nullptr || data_chars == nullptr) {
        if (script_chars) env->ReleaseStringUTFChars(script_path, script_chars);
        if (data_chars) env->ReleaseStringUTFChars(data_directory, data_chars);
        return 2;
    }

    const std::string script(script_chars);
    const std::string data(data_chars);
    env->ReleaseStringUTFChars(script_path, script_chars);
    env->ReleaseStringUTFChars(data_directory, data_chars);

    const std::string temp = data + "/tmp";
    mkdir(temp.c_str(), 0700);
    setenv("HOME", data.c_str(), 1);
    setenv("TMPDIR", temp.c_str(), 1);
    setenv("OMEGA_RUNTIME_STATUS_PATH", (data + "/runtime-status.json").c_str(), 1);
    if (chdir(data.c_str()) != 0) return 3;

    std::vector<std::string> storage = {"omega-node", script};
    std::vector<char *> argv;
    argv.reserve(storage.size());
    for (auto &value : storage) argv.push_back(value.data());

    return node::Start(static_cast<int>(argv.size()), argv.data());
}
