import { describe, it, expect, vi, beforeEach } from "vitest";

const { lookupMock } = vi.hoisted(() => ({ lookupMock: vi.fn() }));

vi.mock("dns/promises", () => ({ lookup: lookupMock }));

import {
  assertSafeMediaUrl,
  getMediaInfo,
  isDirectMediaUrl,
  isPrivateOrLocalAddress,
  isPrivateOrLocalHost,
  isSafeMediaUrl,
  pinUrlToAddress,
  toMediaInfo,
} from "../services/ytdlp.js";

beforeEach(() => {
  lookupMock.mockReset();
  lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
});

describe("media URL safety (any website, no local network)", () => {
  it("accepts public http/https links", () => {
    expect(isSafeMediaUrl("https://example.com/video.mp4")).toBe(true);
    expect(isSafeMediaUrl("http://cdn.example.org/a/b.mp3")).toBe(true);
    expect(isSafeMediaUrl("https://www.youtube.com/watch?v=x")).toBe(true);
  });

  it("refuses local and private addresses", () => {
    for (const url of [
      "http://localhost:3000/x.mp4",
      "http://127.0.0.1/video.mp4",
      "http://192.168.1.20/video.mp4",
      "http://10.0.0.5/video.mp4",
      "http://172.16.0.9/video.mp4",
      "http://[::1]/video.mp4",
    ]) {
      expect(isSafeMediaUrl(url), url).toBe(false);
    }
  });

  it("refuses non http(s) and bad URLs", () => {
    expect(isSafeMediaUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeMediaUrl("ftp://example.com/x.mp4")).toBe(false);
    expect(isSafeMediaUrl("not a url")).toBe(false);
  });

  it("classifies private hosts", () => {
    expect(isPrivateOrLocalHost("localhost")).toBe(true);
    expect(isPrivateOrLocalHost("printer.local")).toBe(true);
    expect(isPrivateOrLocalHost("8.8.8.8")).toBe(false);
    expect(isPrivateOrLocalHost("example.com")).toBe(false);
  });
});

describe("resolved address safety (a public name can point to a private address)", () => {
  it("refuses a hostname that resolves to a private address", async () => {
    lookupMock.mockResolvedValue([{ address: "192.168.1.10", family: 4 }]);
    await expect(assertSafeMediaUrl("https://evil.example/video.mp4")).rejects.toThrow(
      "URL refusée"
    );
  });

  it("refuses when only one of several addresses is private", async () => {
    lookupMock.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ]);
    await expect(assertSafeMediaUrl("https://mixed.example/video.mp4")).rejects.toThrow(
      "URL refusée"
    );
  });

  it("refuses a hostname that resolves to a loopback IPv6 address", async () => {
    lookupMock.mockResolvedValue([{ address: "::1", family: 6 }]);
    await expect(assertSafeMediaUrl("https://v6.example/video.mp4")).rejects.toThrow(
      "URL refusée"
    );
  });

  it("accepts a hostname that resolves only to public addresses", async () => {
    lookupMock.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
    ]);
    await expect(assertSafeMediaUrl("https://example.com/video.mp4")).resolves.toEqual({
      url: "https://example.com/video.mp4",
      host: "example.com",
      address: "93.184.216.34",
    });
  });

  it("does not resolve a literal public address", async () => {
    await expect(assertSafeMediaUrl("https://8.8.8.8/video.mp4")).resolves.toEqual({
      url: "https://8.8.8.8/video.mp4",
      host: "8.8.8.8",
      address: "8.8.8.8",
    });
    expect(lookupMock).not.toHaveBeenCalled();
  });

  it("keeps the real name and carries the checked address", () => {
    expect(pinUrlToAddress("https://example.com:8443/a/b.mp4?x=1", "93.184.216.34")).toEqual({
      url: "https://example.com:8443/a/b.mp4?x=1",
      host: "example.com",
      address: "93.184.216.34",
    });
    expect(pinUrlToAddress("https://example.com/v.mp4", "2606:2800::1")).toEqual({
      url: "https://example.com/v.mp4",
      host: "example.com",
      address: "2606:2800::1",
    });
  });

  it("refuses when the name does not resolve", async () => {
    lookupMock.mockRejectedValue(new Error("ENOTFOUND"));
    await expect(assertSafeMediaUrl("https://nope.invalid/video.mp4")).rejects.toThrow(
      "URL refusée"
    );
  });

  it("classifies resolved addresses", () => {
    expect(isPrivateOrLocalAddress("192.168.1.1")).toBe(true);
    expect(isPrivateOrLocalAddress("8.8.8.8")).toBe(false);
    expect(isPrivateOrLocalAddress("::1")).toBe(true);
    expect(isPrivateOrLocalAddress("fe80::1")).toBe(true);
    expect(isPrivateOrLocalAddress("fd00::1")).toBe(true);
    expect(isPrivateOrLocalAddress("2606:2800::1")).toBe(false);
    expect(isPrivateOrLocalAddress("::ffff:192.168.1.1")).toBe(true);
    expect(isPrivateOrLocalAddress("::ffff:8.8.8.8")).toBe(false);
  });

  it("getMediaInfo refuses before any yt-dlp call", async () => {
    lookupMock.mockResolvedValue([{ address: "172.16.0.9", family: 4 }]);
    await expect(getMediaInfo("https://sneaky.example/video.mp4")).rejects.toThrow(
      "URL refusée"
    );
  });
});

describe("direct media links", () => {
  it("recognises file and stream links", () => {
    expect(isDirectMediaUrl("https://cdn.test/x/video.mp4")).toBe(true);
    expect(isDirectMediaUrl("https://cdn.test/stream.m3u8?token=1")).toBe(true);
    expect(isDirectMediaUrl("https://cdn.test/song.mp3")).toBe(true);
  });

  it("does not treat a normal page as a direct file", () => {
    expect(isDirectMediaUrl("https://example.com/watch?v=1")).toBe(false);
    expect(isDirectMediaUrl("https://example.com/article")).toBe(false);
  });
});

describe("toMediaInfo (generic extractor output)", () => {
  it("reads a single direct file dump", () => {
    const info = toMediaInfo(
      { title: "trailer", ext: "mp4", formats: [{ format_id: "0", ext: "mp4" }] },
      "https://media.w3.org/trailer.mp4"
    );
    expect(info?.title).toBe("trailer");
    expect(info?.url).toBe("https://media.w3.org/trailer.mp4");
    expect(info?.formats).toHaveLength(1);
  });

  it("reads a page dump (html5 extractor style)", () => {
    const info = toMediaInfo(
      {
        title: "HTML Video (1)",
        ext: "mp4",
        formats: [
          { format_id: "0", ext: "mp4" },
          { format_id: "1", ext: "webm" },
        ],
      },
      "https://www.w3schools.com/html/html5_video.asp"
    );
    expect(info?.title).toBe("HTML Video (1)");
    expect(info?.formats).toHaveLength(2);
  });

  it("takes the first entry of a list dump", () => {
    const info = toMediaInfo(
      {
        entries: [
          { title: "First", url: "https://cdn.test/1.mp4", ext: "mp4" },
          { title: "Second", url: "https://cdn.test/2.mp4", ext: "mp4" },
        ],
      },
      "https://example.com/page"
    );
    expect(info?.title).toBe("First");
    expect(info?.url).toBe("https://cdn.test/1.mp4");
  });

  it("skips list entries without an address", () => {
    const info = toMediaInfo(
      {
        entries: [
          { title: "No address" },
          { title: "Real one", webpage_url: "https://example.com/v/2" },
        ],
      },
      "https://example.com/page"
    );
    expect(info?.title).toBe("Real one");
  });

  it("returns null when there is no media data", () => {
    expect(toMediaInfo(null, "https://example.com")).toBeNull();
    expect(toMediaInfo({}, "https://example.com")).toBeNull();
    expect(toMediaInfo({ entries: [] }, "https://example.com")).toBeNull();
    expect(toMediaInfo({ entries: [{ title: "x" }] }, "https://example.com")).toBeNull();
  });
});
