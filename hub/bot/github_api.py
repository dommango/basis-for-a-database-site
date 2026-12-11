"""The few GitHub REST calls the archive bot makes: list its pull requests, open one, edit one;
list its issues, open one, and make sure the labels it files them under exist.

It never merges, approves or closes anything. The token rides only in the Authorization header.
"""
import json
import urllib.error
import urllib.request

API = "https://api.github.com"
UA = "basis-for-a-database-archive-bot/1.0 (+https://github.com/dommango/basis-for-a-database-site)"


def http_send(method, url, headers, data):
    """One request: (status, body text). An HTTP error status is returned, not raised."""
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:  # noqa: S310 (fixed host)
            return response.status, response.read().decode("utf-8")
    except urllib.error.HTTPError as err:
        return err.code, err.read().decode("utf-8", "replace")


class GitHub:
    def __init__(self, token, repo, send=None):
        self.repo = repo
        self.headers = {"Authorization": f"Bearer {token}", "User-Agent": UA,
                        "Accept": "application/vnd.github+json",
                        "X-GitHub-Api-Version": "2022-11-28"}
        self.send = send or http_send

    def call(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        headers = {**self.headers, **({"Content-Type": "application/json"} if data else {})}
        status, text = self.send(method, f"{API}/repos/{self.repo}{path}", headers, data)
        if not 200 <= status < 300:
            raise SystemExit(f"GitHub {method} {path}: HTTP {status} {text[:300]}")
        return json.loads(text) if text else None

    def pulls(self, branch):
        """Every pull request from the bot branch, open or closed, newest first."""
        owner = self.repo.split("/")[0]
        found = self.call("GET", f"/pulls?state=all&head={owner}:{branch}&per_page=50"
                                 "&sort=created&direction=desc") or []
        return sorted(found, key=lambda p: p["number"], reverse=True)

    def create(self, title, body, head, base):
        return self.call("POST", "/pulls", {"title": title, "body": body, "head": head,
                                            "base": base})

    def update(self, number, title, body):
        return self.call("PATCH", f"/pulls/{number}", {"title": title, "body": body})

    def issues(self, label, pages=10):
        """Every issue carrying the label, open or closed (pull requests left out)."""
        out = []
        for page in range(1, pages + 1):
            found = self.call("GET", f"/issues?labels={label}&state=all&per_page=100"
                                     f"&page={page}") or []
            out += [i for i in found if "pull_request" not in i]
            if len(found) < 100:
                break
        return out

    def create_issue(self, title, body, labels):
        return self.call("POST", "/issues", {"title": title, "body": body, "labels": labels})

    def ensure_label(self, name, color, description):
        """Create the label unless the repository has it already."""
        status, _ = self.send("GET", f"{API}/repos/{self.repo}/labels/{name}", self.headers, None)
        if status == 404:
            self.call("POST", "/labels", {"name": name, "color": color,
                                          "description": description})
