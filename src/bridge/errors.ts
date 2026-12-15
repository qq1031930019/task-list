/**
 * 桥接错误统一模型。
 *
 * Tauri 的 `invoke` 在 Rust 返回 `Err(e)` 时会以 reject 的形式抛出 `e` 本身，
 * 可能是 string、对象或 Error。这里统一收敛成 `BridgeError`，让调用点只需 catch 一种类型。
 */

export type BridgeErrorCode =
  /** Rust 侧返回了 Err */
  | "native"
  /** 非 Tauri 环境且没有可用的模拟实现 */
  | "unavailable"
  /** 无法识别的 reject 值 */
  | "unknown";

export class BridgeError extends Error {
  readonly command: string;
  readonly code: BridgeErrorCode;
  readonly detail: unknown;

  constructor(command: string, code: BridgeErrorCode, message: string, detail?: unknown) {
    super(message);
    this.name = "BridgeError";
    this.command = command;
    this.code = code;
    this.detail = detail;
  }

  static from(command: string, raw: unknown): BridgeError {
    if (raw instanceof BridgeError) {
      return raw;
    }
    if (typeof raw === "string") {
      return new BridgeError(command, "native", raw, raw);
    }
    if (raw instanceof Error) {
      return new BridgeError(command, "native", raw.message, raw);
    }
    return new BridgeError(command, "unknown", `命令 ${command} 执行失败`, raw);
  }

  override toString(): string {
    return `${this.name}(${this.command}/${this.code}): ${this.message}`;
  }
}
