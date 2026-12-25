"""Visible, isolated Chrome session for AegisBot's local terminal."""

from contextlib import ExitStack
from pathlib import Path
import re
import time
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit

from desktop_windows import TaskError


class ChromeSession:
    def __init__(self, resources: ExitStack, *, native_input=False):
        self.resources = resources
        self.browser = None
        self.context = None
        self.page = None
        self.pending_demo = None
        self.pending_order = None
        self.native_input = native_input

    def open(self):
        try:
            from playwright.sync_api import Error, sync_playwright
        except ImportError:
            raise TaskError("Install Playwright with the same Python used to start AegisBot: python -m pip install -r chrome_requirements.txt") from None

        try:
            if self.browser is None or not self.browser.is_connected():
                with ExitStack() as startup:
                    driver = startup.enter_context(sync_playwright())
                    browser = driver.chromium.launch(
                        channel="chrome", headless=False, chromium_sandbox=True, timeout=15000,
                    )
                    startup.callback(browser.close)
                    context = browser.new_context(accept_downloads=False)
                    page = context.new_page()
                    self.resources.enter_context(startup.pop_all())
                self.browser, self.context, self.page = browser, context, page
            elif self.page is None or self.page.is_closed():
                self.page = self.context.pages[-1] if self.context.pages else self.context.new_page()
            self.page.bring_to_front()
        except Error:
            raise TaskError("Could not open an AegisBot Chrome window. Check that Google Chrome is installed and run from your Windows desktop.") from None
        return self.page

    def search(self, query):
        page = self.open()
        from playwright.sync_api import Error

        url = "https://www.google.com/search?" + urlencode({"q": query})
        try:
            response = page.goto(url, wait_until="domcontentloaded", timeout=15000)
            destination = urlsplit(page.url)
        except Error:
            raise TaskError("Chrome could not finish opening Google Search.") from None

        if destination.hostname == "consent.google.com":
            raise TaskError("Google is asking for consent. Review it in Chrome and retry the search.")
        if destination.hostname == "www.google.com" and destination.path.startswith("/sorry/"):
            raise TaskError("Google is asking for a human check. Complete it in Chrome and retry the search.")
        if (destination.scheme != "https" or destination.hostname != "www.google.com"
                or destination.path != "/search" or parse_qs(destination.query).get("q") != [query]
                or response is None or not response.ok):
            raise TaskError("Chrome did not load the expected Google search page.")
        try:
            page.locator("#search, #rso").first.wait_for(state="visible", timeout=5000)
        except Error:
            raise TaskError("Google opened, but Chrome could not verify a visible results area. Check the page in Chrome.") from None

    def _visit(self, address):
        page = self.open()
        from playwright.sync_api import Error

        try:
            response = page.goto(address, wait_until="domcontentloaded", timeout=15000)
        except Error:
            raise TaskError("Chrome could not finish loading the requested page.") from None
        destination = urlsplit(page.url)
        if destination.hostname == "consent.youtube.com":
            raise TaskError("YouTube is asking for consent. Review it in Chrome, then retry.")
        if destination.scheme != "https" or response is None or not response.ok:
            raise TaskError("Chrome could not verify that the requested page loaded.")
        return page, destination

    def open_website(self, address):
        self._visit(address)

    def _current_page(self):
        tabs = self._tabs()
        if not tabs:
            raise TaskError("Open a website first.")
        if self.page not in tabs:
            self.page = tabs[-1]
        return self.page

    def prepare_demo_order(self, items, budget):
        self.pending_order = None
        page = self.open()
        from playwright.sync_api import Error

        address = Path(__file__).with_name("food_demo.html").resolve().as_uri()
        try:
            page.goto(address, wait_until="domcontentloaded", timeout=5000)
            dishes = {}
            for index, card in enumerate(page.locator("article[data-price]").all()):
                name = card.get_by_role("heading").inner_text(timeout=3000)
                price = int(card.get_attribute("data-price", timeout=3000))
                dishes[name.casefold()] = (name, price, card.get_by_role("button", name=f"Add {name}", exact=True), index)
            quantities = {}
            for quantity, requested_name in items:
                name = requested_name.strip().casefold()
                if name not in dishes and name.endswith("s"):
                    name = name[:-1]
                if name not in dishes:
                    raise TaskError(f"Dish not found: {requested_name}. Choose a dish from the menu shown in Chrome.")
                quantities[name] = quantities.get(name, 0) + quantity
                if quantities[name] > 4:
                    raise TaskError("The demo allows up to four portions of each dish.")
            fee = int(page.locator("#delivery").get_attribute("data-price", timeout=3000))
            total = fee + sum(dishes[name][1] * quantity for name, quantity in quantities.items())
            if total >= budget:
                raise TaskError(f"That order would cost ₹{total} with delivery. It must be under ₹{budget}. The cart was left empty.")

            desktop_input = None
            if self.native_input:
                from native_demo_input import NativeDemoInput

                desktop_input = NativeDemoInput(page)
                desktop_input.activate()
            lines = []
            first_button = page.locator("article button").first
            first_button.focus(timeout=3000)
            position = 0
            for key, quantity in quantities.items():
                name, price, button, target = dishes[key]
                direction = "ArrowDown" if target > position else "ArrowUp"
                for _ in range(abs(target - position)):
                    if desktop_input:
                        desktop_input.arrow(direction)
                    else:
                        page.keyboard.press(direction)
                    time.sleep(0.35)
                if not button.evaluate("button => document.activeElement === button"):
                    raise TaskError("Keyboard focus did not reach the intended dish.")
                for _ in range(quantity):
                    if desktop_input:
                        desktop_input.click(button)
                    else:
                        self._click_demo_button(button)
                position = target
                lines.append(f"{quantity} × {name} · ₹{quantity * price}")
            if not self._demo_cart_matches(page, lines, total):
                raise TaskError("The displayed cart did not match the requested order.")
        except (Error, TypeError, ValueError):
            raise TaskError("Chrome could not prepare the local food order.") from None

        self.pending_order = (page, address, lines, total, desktop_input)
        return "\n".join([*lines, f"Delivery ₹{fee}. Total ₹{total}, under ₹{budget}.",
                          "Review the cart, then type 'confirm demo order'."])

    @staticmethod
    def _click_demo_button(button):
        # The pauses let the focus and pointer indicators appear in a screen recording.
        button.hover(timeout=3000)
        time.sleep(0.35)
        button.click(timeout=3000)
        time.sleep(0.5)

    @staticmethod
    def _demo_cart_matches(page, lines, total):
        return (page.locator("#cart li").all_text_contents() == lines
                and page.locator("#total").inner_text(timeout=3000) == f"₹{total}")

    def confirm_demo_order(self):
        if self.pending_order is None:
            raise TaskError("Prepare a demo food order first.")
        page, address, lines, total, desktop_input = self.pending_order
        self.pending_order = None
        if self._current_page() != page or page.url != address:
            raise TaskError("The order page changed. Prepare the cart again.")
        from playwright.sync_api import Error

        try:
            receipt = page.locator("#receipt")
            if receipt.is_visible() or not self._demo_cart_matches(page, lines, total):
                raise TaskError("The cart changed or has already been submitted. Prepare it again.")
            checkout = page.get_by_role("button", name="Place demo order", exact=True)
            if desktop_input:
                desktop_input.activate()
                desktop_input.click(checkout)
            else:
                self._click_demo_button(checkout)
            receipt.wait_for(state="visible", timeout=3000)
            result = receipt.inner_text(timeout=3000)
            reference = receipt.get_attribute("data-reference", timeout=3000) or ""
        except Error:
            raise TaskError("Chrome could not verify the demo order. Check the page before retrying.") from None
        if not re.fullmatch(r"[A-F0-9]{8}", reference) or result != f"Demo order {reference} confirmed · ₹{total}":
            raise TaskError("The demo receipt did not match the reviewed total.")
        return result

    def prepare_demo_booking(self, workshop, seats):
        self.pending_demo = None
        page = self.open()
        from playwright.sync_api import Error

        demo_url = Path(__file__).with_name("workshop_demo.html").resolve().as_uri()
        attendee = "Demo Attendee"
        try:
            page.goto(demo_url, wait_until="domcontentloaded", timeout=5000)
            button = page.get_by_role("button", name=re.compile(r"^Reserve " + re.escape(workshop) + "$", re.IGNORECASE))
            if button.count() != 1:
                raise TaskError("No matching demo workshop. Choose one of the titles shown in Chrome.")
            title = button.inner_text(timeout=3000).removeprefix("Reserve ")
            button.click(timeout=3000)
            page.get_by_label("Attendee", exact=True).fill(attendee, timeout=3000)
            page.get_by_label("Seats", exact=True).select_option(seats, timeout=3000)
        except Error:
            raise TaskError("Chrome could not prepare the local workshop form.") from None
        self.pending_demo = (page, demo_url, title, attendee, seats)
        return f"Found {title}. Filled {seats} seat(s) for {attendee}. Review the form, then type 'confirm demo booking'."

    def confirm_demo_booking(self):
        if self.pending_demo is None:
            raise TaskError("Prepare a demo reservation first.")
        page, demo_url, title, attendee, seats = self.pending_demo
        self.pending_demo = None
        if self._current_page() != page or page.url != demo_url:
            raise TaskError("The demo page changed. Prepare the reservation again.")
        from playwright.sync_api import Error

        try:
            if (page.locator("#selected-workshop").inner_text(timeout=3000) != title
                    or page.get_by_label("Attendee", exact=True).input_value(timeout=3000) != attendee
                    or page.get_by_label("Seats", exact=True).input_value(timeout=3000) != seats):
                raise TaskError("The reservation details changed. Prepare and review them again.")
            page.get_by_role("button", name="Confirm demo reservation", exact=True).click(timeout=3000)
            receipt = page.locator("#receipt")
            receipt.wait_for(state="visible", timeout=3000)
            result = receipt.inner_text(timeout=3000)
        except Error:
            raise TaskError("The demo reservation could not be verified. Check Chrome.") from None
        if not result.startswith("Demo reservation ") or not result.endswith(f" · {title} · {seats} seat(s) · {attendee}"):
            raise TaskError("The demo receipt did not match the reservation.")
        return result

    def follow_link(self, label):
        page = self._current_page()
        from playwright.sync_api import Error

        source = page.url
        origin = urlsplit(source)
        if origin.scheme != "https":
            raise TaskError("Open an HTTPS website first.")
        try:
            links = page.get_by_role("link", name=re.compile(re.escape(label), re.IGNORECASE)).filter(visible=True)
            addresses = links.evaluate_all("links => links.map(link => link.getAttribute('href'))")
        except Error:
            raise TaskError("Chrome could not inspect the current page's links.") from None

        targets = {urljoin(source, address) for address in addresses if address}
        if len(targets) != 1:
            raise TaskError("No unique link matched. Try a more specific label.")
        target = targets.pop()
        destination = urlsplit(target)
        if (destination.scheme, destination.netloc) != (origin.scheme, origin.netloc):
            raise TaskError("That link leads to another site. Use 'open' with its address if you want to visit it.")
        _, loaded = self._visit(target)
        return f"Opened the matching link in Chrome at {loaded.hostname}."

    def read_page(self):
        page = self._current_page()
        from playwright.sync_api import Error

        try:
            content = page.locator("main:visible").first
            if not content.count():
                content = page.locator("body")
            excerpt = content.inner_text(timeout=5000)
        except Error:
            raise TaskError("Chrome could not read the current page.") from None
        # Web content is display text. Drop characters that can control the terminal.
        lines = [" ".join("".join(c for c in line if c.isprintable()).split())
                 for line in excerpt.splitlines()]
        excerpt = "\n".join(line for line in lines if line)[:1800].strip()
        if not excerpt:
            raise TaskError("The current page has no readable text.")
        return f"Page excerpt from {urlsplit(page.url).hostname or 'Chrome'}\n{excerpt}"

    def open_youtube(self):
        self._visit_youtube("/")

    def _visit_youtube(self, path):
        page, destination = self._visit("https://www.youtube.com" + path)
        if destination.hostname != "www.youtube.com" or destination.path != urlsplit(path).path:
            raise TaskError("Chrome did not reach the expected YouTube page. Check it for a consent or human check.")
        return page, destination

    def search_youtube(self, query):
        page, destination = self._visit_youtube("/results?" + urlencode({"search_query": query}))
        if parse_qs(destination.query).get("search_query") != [query]:
            raise TaskError("Chrome did not reach the expected YouTube search.")
        return page

    def play_youtube(self, query):
        page = self.search_youtube(query)
        from playwright.sync_api import Error

        try:
            result = page.locator('a#video-title[href^="/watch?v="]:visible').first
            href = result.get_attribute("href", timeout=8000) or ""
        except Error:
            raise TaskError("No playable YouTube result was located. Check the results in Chrome.") from None
        video_id = parse_qs(urlsplit(href).query).get("v", [""])[0]
        if not href.startswith("/watch?v=") or not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
            raise TaskError("YouTube did not provide a valid video result.")

        page, destination = self._visit_youtube("/watch?v=" + video_id)
        if parse_qs(destination.query).get("v") != [video_id]:
            raise TaskError("YouTube opened a different video.")
        try:
            player = page.locator("#movie_player")
            play_button = player.locator('button.ytp-play-button[data-title-no-tooltip="Play"]')
            if play_button.is_visible():
                play_button.click(timeout=3000)
            page.wait_for_function("""() => {
                const video = document.querySelector('#movie_player:not(.ad-showing) video');
                return video && !video.paused && !video.ended && video.currentTime > 0;
            }""", timeout=15000)
        except Error:
            raise TaskError("YouTube opened the video, but playback could not be verified. Check the player in Chrome.") from None

    def _tabs(self):
        if self.browser is None or not self.browser.is_connected():
            return []
        return self.context.pages

    def new_tab(self):
        if self._tabs():
            self.page = self.context.new_page()
        self.open()
        return "Opened a new Chrome tab."

    def close_tab(self):
        tabs = self._tabs()
        if not tabs:
            return "There are no AegisBot tabs to close."
        page = self.page if self.page in tabs else tabs[-1]
        page.close()
        self.page = self.context.pages[-1] if self.context.pages else None
        if self.page:
            self.page.bring_to_front()
        return "Closed the current Chrome tab."

    def list_tabs(self):
        return "\n".join(
            f"{number}. {urlsplit(page.url).hostname or 'Blank tab'}{' (current)' if page == self.page else ''}"
            for number, page in enumerate(self._tabs(), 1)
        ) or "There are no AegisBot tabs."

    def switch_tab(self, number):
        tabs = self._tabs()
        if not 1 <= number <= len(tabs):
            raise TaskError("That tab does not exist. Use 'list tabs' to see the available tabs.")
        self.page = tabs[number - 1]
        self.page.bring_to_front()
        return f"Switched to tab {number}."

    def navigate_history(self, action):
        if not self._tabs():
            raise TaskError("Open Chrome before using its navigation controls.")
        page = self.open()
        from playwright.sync_api import Error

        operation = {"back": page.go_back, "forward": page.go_forward, "reload": page.reload, "refresh": page.reload}[action]
        before = page.url
        try:
            response = operation(wait_until="domcontentloaded", timeout=15000)
        except Error:
            raise TaskError("Chrome could not finish the navigation.") from None
        if response is not None and not response.ok:
            raise TaskError("Chrome received an error loading the page.")
        if action in {"back", "forward"} and response is None and page.url == before:
            return f"No page to go {action} to."
        return "Chrome navigation finished."

    def close(self):
        if self.browser is None or not self.browser.is_connected():
            return False
        from playwright.sync_api import Error

        try:
            self.browser.close()
        except Error:
            if self.browser.is_connected():
                raise TaskError("Could not close AegisBot Chrome.") from None
        return True

    def wait_until_closed(self):
        if self.page and not self.page.is_closed() and self.browser.is_connected():
            from playwright.sync_api import Error

            try:
                self.page.wait_for_event("close", timeout=0)
            except Error:
                if not self.page.is_closed() and self.browser.is_connected():
                    raise TaskError("The Chrome session ended unexpectedly.") from None
