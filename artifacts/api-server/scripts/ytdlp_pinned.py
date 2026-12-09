#!/usr/bin/env python3
"""yt-dlp with a pinned address.

The Node guard resolves a host name once, refuses private results,
and passes one checked public address here. This script replaces
socket.getaddrinfo for that host only, so yt-dlp can never resolve
the name a second time to a different (private) address. The URL,
Host header, SNI and certificate check keep the real host name, so
HTTPS still verifies exactly as a normal fetch.

Modes (JSON on stdin, JSON lines on stdout):
  info     {url, pinnedHost, pinnedAddress} -> {info} | {error}
  convert  {url, pinnedHost, pinnedAddress, format, mergeFormat,
            audioFormat, outtmpl} -> {filePath} | {error}
           Progress lines: {"progress": percent}

stdout is kept clean of yt-dlp's own prints by a logger that drops
messages. Progress goes through the hook only.
"""
import json
import socket
import sys


def pin_host(host, address):
    """Return a getaddrinfo replacement pinned to one checked address."""
    original = socket.getaddrinfo
    is_v6 = ":" in address

    def pinned(h, port, family=0, type=0, proto=0, flags=0):
        if h == host:
            fam = socket.AF_INET6 if is_v6 else socket.AF_INET
            return [(fam, socket.SOCK_STREAM, 6, "", (address, port))]
        return original(h, port, family, type, proto, flags)

    return pinned


def clean_error(err):
    text = str(err)
    for line in reversed(text.splitlines()):
        line = line.strip()
        if line.startswith("ERROR"):
            return line
    return text[:500]


def main():
    req = json.load(sys.stdin)
    url = req["url"]
    host = req.get("pinnedHost") or ""
    address = req.get("pinnedAddress") or ""

    original = socket.getaddrinfo
    if host and address:
        socket.getaddrinfo = pin_host(host, address)

    import yt_dlp

    # yt-dlp still prints [download] lines to stdout. A logger that
    # drops everything keeps stdout a clean JSON channel.
    class SilentLogger:
        def debug(self, msg):
            pass

        def warning(self, msg):
            pass

        def error(self, msg):
            pass

    def progress_hook(d):
        if d.get("status") == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            done = d.get("downloaded_bytes") or 0
            if total:
                msg = {"progress": round(done * 100 / total, 1)}
                sys.stdout.write(json.dumps(msg) + "\n")
                sys.stdout.flush()

    opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "logger": SilentLogger(),
        "noprogress": True,
    }
    # Ask for the remote solver only when the caller allows it.
    if req.get("remoteComponents"):
        opts["remote_components"] = ["ejs:github"]

    mode = req.get("mode", "info")
    try:
        if mode == "convert":
            opts["format"] = req["format"]
            opts["outtmpl"] = req["outtmpl"]
            opts["progress_hooks"] = [progress_hook]
            if req.get("mergeFormat"):
                opts["merge_output_format"] = req["mergeFormat"]
            if req.get("audioFormat"):
                opts["postprocessors"] = [{
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": req["audioFormat"],
                    "preferredquality": "0",
                }]
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
            downloaded = (info or {}).get("_filename") or ""
            sys.stdout.write(json.dumps({"filePath": downloaded}) + "\n")
        else:
            opts["skip_download"] = True
            opts["extract_flat"] = False
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=False)
            sys.stdout.write(json.dumps({"info": info}) + "\n")
    except Exception as err:  # yt-dlp raises DownloadError with ERROR lines
        sys.stdout.write(json.dumps({"error": clean_error(err)}) + "\n")
    finally:
        socket.getaddrinfo = original


if __name__ == "__main__":
    main()
