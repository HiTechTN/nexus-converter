import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../app.js";

const ADMIN_EMAIL = "azmi.hitech@gmail.com";
const ADMIN_PASSWORD = "secret123";
const USER_EMAIL = `free-${Date.now()}@test.local`;
const USER_PASSWORD = "secret123";

async function register(email: string, password: string) {
  return request(app).post("/api/auth/register").send({ email, password });
}

describe("Auth, user and admin routes", () => {
  it("registers a normal user and a seeded admin", async () => {
    const user = await register(USER_EMAIL, USER_PASSWORD);
    expect(user.status).toBe(201);
    expect(user.body.token).toBeTruthy();
    expect(user.body.user.role).toBe("free");

    const admin = await register(ADMIN_EMAIL, ADMIN_PASSWORD);
    expect(admin.status).toBe(201);
    expect(admin.body.user.role).toBe("admin");
  });

  it("rejects a duplicate email", async () => {
    const res = await register(USER_EMAIL, USER_PASSWORD);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("EMAIL_EXISTS");
  });

  it("rejects a wrong password", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: USER_EMAIL, password: "wrong-password" });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("INVALID_CREDENTIALS");
  });

  it("logs in and returns the profile", async () => {
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: USER_EMAIL, password: USER_PASSWORD });

    expect(login.status).toBe(200);

    const me = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${login.body.token}`);

    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(USER_EMAIL);
  });

  it("protects the user and admin routes", async () => {
    const anonymous = await request(app).get("/api/user/profile");
    expect(anonymous.status).toBe(401);

    const mine = await request(app)
      .post("/api/auth/login")
      .send({ email: USER_EMAIL, password: USER_PASSWORD });

    const profile = await request(app)
      .get("/api/user/profile")
      .set("Authorization", `Bearer ${mine.body.token}`);
    expect(profile.status).toBe(200);

    const forbidden = await request(app)
      .get("/api/admin/stats")
      .set("Authorization", `Bearer ${mine.body.token}`);
    expect(forbidden.status).toBe(403);

    const admin = await request(app)
      .post("/api/auth/login")
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });

    const stats = await request(app)
      .get("/api/admin/stats")
      .set("Authorization", `Bearer ${admin.body.token}`);
    expect(stats.status).toBe(200);
    expect(typeof stats.body.totalUsers).toBe("number");
  });

  it("keeps media open when REQUIRE_AUTH is not true", async () => {
    const res = await request(app)
      .post("/api/media/info")
      .send({ url: "https://example.com/video" });

    // No 401: the request reaches the media route.
    expect(res.status).not.toBe(401);
  });
});
