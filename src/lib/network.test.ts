import { test } from "node:test";
import assert from "node:assert/strict";
import { averageResolutionDays, canManageNetwork, durationLabel, facilityState, parseCoordinates, worstSeverity } from "./network";

test("worstSeverity garde la criticité la plus grave", () => {
  assert.equal(worstSeverity([]), null);
  assert.equal(worstSeverity(["basse", "moyenne"]), "moyenne");
  assert.equal(worstSeverity(["basse", "grande", "moyenne"]), "grande");
});

test("facilityState : retiré prime, sinon la pire alerte, sinon normal", () => {
  assert.equal(facilityState("actif", []), "normal");
  assert.equal(facilityState("actif", ["basse"]), "basse");
  assert.equal(facilityState("retire", ["grande"]), "retire");
});

test("parseCoordinates lit les liens Google Maps et les coordonnées seules", () => {
  assert.deepEqual(parseCoordinates("https://www.google.com/maps/place/Clinique/@5.3601,-3.9755,17z/data=x"), { lat: 5.3601, lng: -3.9755 });
  assert.deepEqual(parseCoordinates("https://www.google.com/maps/place/X/data=!3m1!4b1!4m6!3m5!3d5.29!4d-4.01"), { lat: 5.29, lng: -4.01 });
  assert.deepEqual(parseCoordinates("https://maps.google.com/?q=5.31,-4.02"), { lat: 5.31, lng: -4.02 });
  assert.deepEqual(parseCoordinates("5.3601, -3.9755"), { lat: 5.3601, lng: -3.9755 });
  assert.equal(parseCoordinates("https://maps.app.goo.gl/abc"), null);
  assert.equal(parseCoordinates("95, 10"), null);
});

test("durées et délai moyen", () => {
  assert.equal(durationLabel("2026-12-28T09:00:00Z", "2026-12-30T14:00:00Z"), "2 j 5 h");
  assert.equal(durationLabel("2026-12-30T09:00:00Z", "2026-12-30T12:30:00Z"), "3 h");
  assert.equal(averageResolutionDays([{ reported_at: "2026-12-01T00:00:00Z", resolved_at: "2026-12-03T00:00:00Z" }, { reported_at: "2026-12-01T00:00:00Z", resolved_at: null }]), 2);
});

test("seuls admin et Admin Réseau gèrent le réseau", () => {
  assert.ok(canManageNetwork("admin"));
  assert.ok(canManageNetwork("network_admin"));
  assert.ok(!canManageNetwork("manager"));
});
