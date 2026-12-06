"use client";
export function BorrowerSignout() {
  return (
    <button
      className="borrower-signout"
      onClick={async () => {
        const response = await fetch("/api/borrower/logout", {
          method: "POST",
        });
        if (response.ok) window.location.assign("/borrower");
      }}
    >
      Sign out of borrower session
    </button>
  );
}
