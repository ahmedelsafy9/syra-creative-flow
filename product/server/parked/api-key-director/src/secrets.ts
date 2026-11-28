// API keys. Read from the environment or Windows Credential Manager at the moment they are needed; never written to a
// file, never sent to the UI, and every value read is registered with the redactor so it cannot reach a log or an event.
// The Credential Manager read is lifted from Creative OS (src/providers/secrets.mjs).

import { execFile } from "node:child_process";

export type SecretName = "anthropic" | "fish-audio" | "gemini";

/** Where each key may come from, in order. The first that has a value wins. */
const SOURCES: Record<SecretName, string[]> = {
  anthropic: ["env:ANTHROPIC_API_KEY", "credman:SYRA Creative Flow/anthropic"],
  "fish-audio": ["env:FISH_API_KEY", "credman:SYRA Creative Flow/fish-audio", "credman:CreativeOS/fish-audio"],
  gemini: ["env:GEMINI_API_KEY", "credman:SYRA Creative Flow/gemini"],
};

/** The Credential Manager target the person stores each key under (shown in Settings and the README). */
export const CREDMAN_TARGET: Record<SecretName, string> = {
  anthropic: "SYRA Creative Flow/anthropic",
  "fish-audio": "SYRA Creative Flow/fish-audio",
  gemini: "SYRA Creative Flow/gemini",
};

const CREDREAD = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace SyraFlow -Name Cred -MemberDefinition @'
[DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)] public static extern bool CredRead(string target, int type, int flags, out System.IntPtr cred);
[DllImport("advapi32.dll")] public static extern void CredFree(System.IntPtr cred);
[System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential, CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public struct CREDENTIAL { public int Flags; public int Type; public string TargetName; public string Comment; public long LastWritten; public int CredentialBlobSize; public System.IntPtr CredentialBlob; public int Persist; public int AttributeCount; public System.IntPtr Attributes; public string TargetAlias; public string UserName; }
'@
$p = [System.IntPtr]::Zero
if (-not [SyraFlow.Cred]::CredRead($env:SYRA_FLOW_CRED_TARGET, 1, 0, [ref]$p)) { exit 3 }
$c = [System.Runtime.InteropServices.Marshal]::PtrToStructure($p, [type][SyraFlow.Cred+CREDENTIAL])
$s = [System.Runtime.InteropServices.Marshal]::PtrToStringUni($c.CredentialBlob, $c.CredentialBlobSize / 2)
[SyraFlow.Cred]::CredFree($p)
[Console]::Out.Write($s)
`;

function credRead(target: string): Promise<string | null> {
  if (process.platform !== "win32") return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", CREDREAD],
      { env: { ...process.env, SYRA_FLOW_CRED_TARGET: target }, windowsHide: true, timeout: 15_000 },
      (error, stdout) => resolve(error ? null : String(stdout).trim() || null),
    );
  });
}

const known = new Set<string>();

/** Removes every secret value this process has read from a string. */
export function redact(text: string): string {
  let out = text;
  for (const s of known) if (s.length >= 8) out = out.split(s).join("[key]");
  return out;
}

export class Secrets {
  private cache = new Map<SecretName, { value: string | null; at: number }>();

  constructor(private readonly read: (target: string) => Promise<string | null> = credRead) {}

  /** The key, or null when none is set. Cached for a minute so a newly stored key is picked up without a restart. */
  async get(name: SecretName): Promise<string | null> {
    const hit = this.cache.get(name);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;
    let value: string | null = null;
    for (const src of SOURCES[name]) {
      if (src.startsWith("env:")) value = process.env[src.slice(4)]?.trim() || null;
      else value = await this.read(src.slice(8));
      if (value) break;
    }
    if (value) known.add(value);
    this.cache.set(name, { value, at: Date.now() });
    return value;
  }

  async has(name: SecretName): Promise<boolean> {
    return !!(await this.get(name));
  }

  forget(name: SecretName): void {
    this.cache.delete(name);
  }
}
