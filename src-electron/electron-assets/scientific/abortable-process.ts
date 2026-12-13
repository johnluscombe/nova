import {
    execFile,
    type ExecFileOptionsWithStringEncoding
} from "node:child_process";

/**
 * Stop the worker on cancellation and await process exit before the host
 * removes staging files.
 *
 * @param signal - Optional cancellation signal for pending asynchronous work.
 * @param onProgress - Callback receiving completed work as an integer
 * percentage.
 * @param progressPrefix - Progress prefix used by abortable process.
 * @returns Stop the worker on cancellation and await process exit before the
 * host removes staging files.
 */
export function abortableProcess(
    signal: AbortSignal,
    onProgress?: (percent: number) => void,
    progressPrefix = "NOVA_EXPORT_PROGRESS:"
) {
    return (
        executable: string,
        args: string[],
        options: ExecFileOptionsWithStringEncoding
    ): Promise<{ stdout: string }> =>
        new Promise((resolve, reject) => {
            if (signal.aborted) {
                reject(new DOMException("Export cancelled", "AbortError"));
                return;
            }
            let failure: Error | null = null;
            let output = "";
            let forceKill: ReturnType<typeof setTimeout> | undefined;
            const child = execFile(
                executable,
                args,
                options,
                (error, stdout) => {
                    failure = error;
                    output = stdout;
                }
            );
            // stderr carries newline-delimited progress; stdout remains the worker JSON result.
            let pending = "";
            child.stderr?.on("data", (chunk: string | Buffer) => {
                pending += chunk.toString();
                const lines = pending.split("\n");
                pending = lines.pop() ?? "";
                for (const line of lines) {
                    let match;

                    if (line.startsWith(progressPrefix)) {
                        match = /^(\d+)$/.exec(
                            line.slice(progressPrefix.length)
                        );
                    } else {
                        match = null;
                    }
                    if (match) {
                        const percent = Number(match[1]);
                        if (percent >= 0 && percent <= 100) {
                            onProgress?.(percent);
                        }
                    }
                }
            });
            let stopping = false;

            const cancel = () => {
                if (stopping) {
                    return;
                }
                stopping = true;
                child.kill("SIGTERM");
                forceKill = setTimeout(() => child.kill("SIGKILL"), 1500);
                forceKill.unref();
            };

            signal.addEventListener("abort", cancel, { once: true });
            child.once("error", error => {
                failure = error;
            });
            child.once("close", () => {
                clearTimeout(forceKill);
                signal.removeEventListener("abort", cancel);
                if (signal.aborted) {
                    reject(new DOMException("Export cancelled", "AbortError"));
                } else if (failure) {
                    reject(failure);
                } else {
                    resolve({ stdout: output });
                }
            });
            if (signal.aborted) {
                cancel();
            }
        });
}
