// jsdom no deja espiar window.location.assign/replace: se reemplaza por un objeto controlable.
export type FakeLocation = {
  assign: jest.Mock;
  replace: jest.Mock;
  pathname: string;
  search: string;
  origin: string;
  href: string;
};

const original = window.location;

export function mockLocation(pathAndSearch = "/"): FakeLocation {
  const url = new URL(pathAndSearch, "http://localhost");
  const fake: FakeLocation = {
    assign: jest.fn(),
    replace: jest.fn(),
    pathname: url.pathname,
    search: url.search,
    origin: url.origin,
    href: url.href,
  };
  delete (window as { location?: Location }).location;
  (window as unknown as { location: FakeLocation }).location = fake;
  return fake;
}

export function restoreLocation() {
  (window as unknown as { location: Location }).location = original;
}
