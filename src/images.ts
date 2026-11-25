import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { promisify } from "node:util";

import { listModels } from "./llm";
import { LOCAL_PROVIDER, providerOf } from "./providers";
import { loadSettings } from "./settings";

const execFileAsync = promisify(execFile);

export type ImageInput = {
  name: string;
  mime: string;
  /** base64 */
  data: string;
};

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

export const isImagePath = (path: string): boolean =>
  extname(path).toLowerCase() in MIME;

export async function loadImageFile(
  path: string,
  root = process.cwd()
): Promise<ImageInput | null> {
  if (!isImagePath(path)) {
    return null;
  }

  const full = resolve(
    root,
    path.startsWith("~/") ? join(homedir(), path.slice(2)) : path
  );

  try {
    const info = await stat(full);

    if (!info.isFile() || info.size > MAX_IMAGE_BYTES) {
      return null;
    }

    return {
      name: basename(full),
      mime: MIME[extname(full).toLowerCase()],
      data: (await readFile(full)).toString("base64"),
    };
  } catch {
    return null;
  }
}

/** Image paths in a prompt: bare, `@path`, quoted, or shell-escaped (drag and drop). */
export function extractImagePaths(prompt: string): string[] {
  const found: string[] = [];
  const pattern =
    /(?:^|\s)@?("[^"\n]+"|'[^'\n]+'|(?:\\ |\S)+?\.(?:png|jpe?g|gif|webp))(?=\s|$|[.,;:!?)])/gi;

  for (const match of prompt.matchAll(pattern)) {
    const path = match[1]
      .replace(/^["']|["']$/g, "")
      .replace(/\\ /g, " ");

    if (isImagePath(path) && !found.includes(path)) {
      found.push(path);
    }
  }

  return found;
}

const MAC_SCRIPT = (file: string) => [
  "-e",
  `set png to (the clipboard as «class PNGf»)`,
  "-e",
  `set f to open for access POSIX file "${file}" with write permission`,
  "-e",
  "set eof f to 0",
  "-e",
  "write png to f",
  "-e",
  "close access f",
];

// Finder copies (a file, not pixels) expose a file URL instead of image data.
const MAC_FILE_SCRIPT = [
  "-e",
  "POSIX path of (the clipboard as «class furl»)",
];

export type ClipboardResult = {
  image: ImageInput | null;
  /** Why no image was returned, for the user. */
  reason?: string;
};

/** Read an image from the system clipboard, or null if there is none. */
export async function readClipboardImage(): Promise<ImageInput | null> {
  return (await readClipboardImageDetailed()).image;
}

export async function readClipboardImageDetailed(): Promise<ClipboardResult> {
  const dir = await mkdtemp(join(tmpdir(), "forge-img-"));
  const file = join(dir, "clipboard.png");
  let reason = "the clipboard has no image";

  try {
    let data: Buffer | null = null;

    if (process.platform === "darwin") {
      try {
        await execFileAsync("osascript", MAC_SCRIPT(file), { timeout: 5000 });
        data = await readFile(file);
      } catch {
        // Not PNG data: try a copied image file, then TIFF (some apps).
        try {
          const { stdout } = await execFileAsync("osascript", MAC_FILE_SCRIPT, {
            timeout: 5000,
          });
          const loaded = await loadImageFile(stdout.trim());

          if (loaded) return { image: loaded };

          reason = "the copied file is not a supported image (png, jpg, gif, webp) or is over 8 MB";
        } catch {
          try {
            const tiff = join(dir, "clipboard.tiff");

            await execFileAsync(
              "osascript",
              [
                "-e", `set d to (the clipboard as «class TIFF»)`,
                "-e", `set f to open for access POSIX file "${tiff}" with write permission`,
                "-e", "set eof f to 0",
                "-e", "write d to f",
                "-e", "close access f",
              ],
              { timeout: 5000 }
            );
            await execFileAsync("sips", ["-s", "format", "png", tiff, "--out", file], {
              timeout: 10000,
            });
            data = await readFile(file);
          } catch {
            reason =
              "the clipboard has no image (macOS may also be blocking access: allow your terminal in System Settings > Privacy & Security)";
          }
        }
      }
    } else if (process.platform === "linux") {
      const attempts: [string, string[]][] = [
        ["wl-paste", ["--type", "image/png"]],
        ["xclip", ["-selection", "clipboard", "-t", "image/png", "-o"]],
      ];
      let anyTool = false;

      for (const [cmd, args] of attempts) {
        try {
          const { stdout } = await execFileAsync(cmd, args, {
            encoding: "buffer",
            maxBuffer: MAX_IMAGE_BYTES,
            timeout: 5000,
          });

          anyTool = true;

          if (stdout.length > 0) {
            data = stdout;
            break;
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") anyTool = true;
        }
      }

      if (!data && !anyTool) {
        reason = "install wl-clipboard (Wayland) or xclip (X11) to read clipboard images";
      }
    } else {
      reason = `clipboard images are not supported on ${process.platform}`;
    }

    if (data && data.length > MAX_IMAGE_BYTES) {
      return { image: null, reason: "the image is larger than 8 MB" };
    }

    if (!data || data.length === 0) {
      return { image: null, reason };
    }

    return {
      image: {
        name: "clipboard.png",
        mime: "image/png",
        data: data.toString("base64"),
      },
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const VISION_HINT = /(vl\b|-vl|llava|vision|gemma3|minicpm-v|moondream|bakllava|granite3.2-vision|mistral-small3)/i;

/** The model used for turns that include images. */
export async function resolveVisionModel(): Promise<{
  model: string | null;
  installed: string[] | null;
}> {
  const configured =
    process.env.FORGE_VISION_MODEL || loadSettings().visionModel;
  const installed = await listModels();

  if (configured) {
    return { model: configured, installed };
  }

  const preferred = installed?.find(
    (m) => m === "forge-vision" || m === "forge-vision:latest"
  );

  return {
    model: preferred ?? installed?.find((m) => VISION_HINT.test(m)) ?? null,
    installed,
  };
}

/**
 * Model for a turn with images: an explicit vision model, else the current
 * model when it is hosted (those are normally multimodal), else a local one.
 */
export async function resolveImageModel(currentRef: string): Promise<{
  model: string | null;
  installed: string[] | null;
}> {
  const vision = await resolveVisionModel();
  const configured =
    process.env.FORGE_VISION_MODEL || loadSettings().visionModel;

  if (!configured && providerOf(currentRef) !== LOCAL_PROVIDER) {
    return { model: currentRef, installed: vision.installed };
  }

  return vision;
}

export const VISION_SETUP_HINT =
  "Images need a vision-capable model. Install one with:\n" +
  "  forge setup vision   (builds forge-vision from qwen2.5vl:7b)\n  or: ollama pull llava / gemma3\n" +
  "then set it with /model vision <name> (or FORGE_VISION_MODEL).";
