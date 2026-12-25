"""Run an explicit Chrome search from typed text or offline speech on Windows."""

import argparse
import re
import sys
import threading
from contextlib import ExitStack

from chrome_session import ChromeSession
from desktop_windows import TaskError, recognize_speech


SEARCH_COMMAND = re.compile(
    r"^(?:open chrome and search(?: for)?|search(?: (?:in|on) chrome)?(?: for)?)(?:\s+|$)",
    re.IGNORECASE,
)
WEBSITE_COMMAND = re.compile(r"(?:open|go to|visit)\s+((?:https://)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:[/?#]\S*)?)", re.IGNORECASE)
HELP = (
    "Open or close Chrome · open youtube · open example.com · search for <query>\n"
    "play <video or song> · play a video · play a song · search YouTube for <query>\n"
    "new tab · close tab · list tabs · switch to tab <number> · back · forward · reload\n"
    "follow link <label> · read page\n"
    "order 2 paneer wraps and 1 lime soda under 500 in the demo · confirm demo order\n"
    "book <1–4> seats for <workshop> in the demo · confirm demo booking\n"
    ":voice listens for one command · :quit closes the prompt"
)


def run_command(command, chrome):
    command = command.strip()
    if not command:
        raise TaskError("Enter a search query.")

    command = re.sub(r"^open\s+chrome\s+and\s+", "", command, flags=re.IGNORECASE)
    if not command:
        raise TaskError("Enter an action after 'open chrome and'.")
    action = command.rstrip(".!?").casefold()
    if action in {"help", ":help", "what can you do"}:
        return HELP
    if action == "confirm demo order":
        return chrome.confirm_demo_order()
    order = re.fullmatch(r"order\s+(.+?)\s+under\s+([1-9][0-9]{0,4})\s+in the demo[.!]?", command, re.IGNORECASE)
    if order:
        items = []
        for part in re.split(r"\s+and\s+", order[1], flags=re.IGNORECASE):
            item = re.fullmatch(r"([1-4])\s+([\w -]+)", part.strip())
            if not item:
                raise TaskError("Give each dish a quantity from 1 to 4.")
            items.append((int(item[1]), item[2]))
        return chrome.prepare_demo_order(items, int(order[2]))
    if action == "confirm demo booking":
        return chrome.confirm_demo_booking()
    booking = re.fullmatch(r"book\s+([1-4])\s+seats?\s+for\s+(.+?)\s+in the demo[.!]?", command, re.IGNORECASE)
    if booking:
        return chrome.prepare_demo_booking(booking[2], booking[1])
    if action == "read page":
        return chrome.read_page()
    link = re.fullmatch(r"follow link\s+(.+)", command, re.IGNORECASE)
    if link:
        return chrome.follow_link(link[1])
    if action in {"open chrome", "chrome"}:
        chrome.open()
        return "AegisBot Chrome is open."
    if action == "close chrome":
        return "AegisBot Chrome closed." if chrome.close() else "AegisBot Chrome is already closed."
    if action in {"open youtube", "open youtube.com", "open www.youtube.com"}:
        chrome.open_youtube()
        return "YouTube loaded in Chrome."
    youtube_request = re.fullmatch(r"(?:open youtube(?:\.com)? and )?play(?:\s+(.+))?", command, re.IGNORECASE)
    if youtube_request:
        title = (youtube_request[1] or "a video").strip()
        query = {"a video": "nature documentary", "a song": "instrumental music"}.get(title.rstrip(".!?").casefold(), title)
        chrome.play_youtube(query)
        return f"Playing a YouTube result for {query}."
    youtube_search = re.fullmatch(r"search youtube for\s+(.+)", command, re.IGNORECASE)
    if youtube_search:
        chrome.search_youtube(youtube_search[1])
        return "YouTube search results loaded."
    website = WEBSITE_COMMAND.fullmatch(command)
    if website:
        address = website[1]
        chrome.open_website(address if address.lower().startswith("https://") else f"https://{address}")
        return "Website loaded in Chrome."
    if action == "new tab":
        return chrome.new_tab()
    if action == "close tab":
        return chrome.close_tab()
    if action == "list tabs":
        return chrome.list_tabs()
    tab_number = re.fullmatch(r"switch to tab ([1-9][0-9]{0,3})", action)
    if tab_number:
        return chrome.switch_tab(int(tab_number[1]))
    if action in {"back", "go back", "forward", "go forward", "reload", "refresh"}:
        return chrome.navigate_history(action.removeprefix("go "))

    query = SEARCH_COMMAND.sub("", command, count=1)
    if not query:
        raise TaskError("Enter a search query after the command.")
    first_word = re.match(r"\S+", action)
    if query == command and first_word and first_word[0] in {"open", "close", "play", "visit", "go", "switch", "click", "type", "scroll", "pause", "stop", "download", "delete", "install", "send", "follow", "read", "book", "confirm", "order"}:
        raise TaskError("That action is unavailable. Type ':help' for commands or use 'search for' to search those words.")
    chrome.search(query)
    return "Google search results loaded in Chrome."


def listen():
    print("Listening for one command...")
    cancel = threading.Event()
    try:
        return recognize_speech(cancel)
    finally:
        cancel.set()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Open Chrome or run a Google search.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--voice", action="store_true", help="listen for one offline voice command")
    mode.add_argument("--prompt", action="store_true", help="keep the command prompt open")
    parser.add_argument("--native-input", action="store_true", help="use the Windows mouse and keyboard in the local food demo")
    parser.add_argument("command", nargs="*", help="search query or 'open chrome'")
    options = parser.parse_args(argv)
    if (options.voice or options.prompt) and options.command:
        parser.error("choose a mode or enter a command")

    try:
        with ExitStack() as resources:
            chrome = ChromeSession(resources, native_input=options.native_input)
            if options.prompt:
                print(HELP)
                while True:
                    command = input("AegisBot> ").strip()
                    if command.casefold() == ":quit":
                        return 0
                    if not command:
                        continue
                    try:
                        print(run_command(listen() if command.casefold() == ":voice" else command, chrome))
                    except TaskError as error:
                        print(error, file=sys.stderr)
            command = listen() if options.voice else (
                " ".join(options.command) if options.command else input("AegisBot> ")
            )
            exit_code = 0
            try:
                print(run_command(command, chrome), flush=True)
            except TaskError as error:
                print(error, file=sys.stderr)
                exit_code = 1
            chrome.wait_until_closed()
            return exit_code
    except (EOFError, KeyboardInterrupt):
        print("Cancelled.", file=sys.stderr)
        return 130
    except TaskError as error:
        print(error, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
