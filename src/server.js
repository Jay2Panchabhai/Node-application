
const http = require("http");
const { Pool } = require("pg");
const { createClient } = require("redis");

const PORT = process.env.PORT || 3000;

// PostgreSQL connection pool
const db = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 3000
});

// Redis connection
const redis = createClient({
    url: process.env.REDIS_URL,
    socket: {
        connectTimeout: 3000,
        reconnectStrategy: (retries) => Math.min(retries * 500, 5000)
    }
});

redis.on("error", (err) => {
    console.error("Redis error:", err.message);
});

// Health check
async function checkHealth() {
    const results = await Promise.allSettled([
        db.query("SELECT 1"),
        redis.ping()
    ]);

    const databaseConnected = results[0].status === "fulfilled";
    const redisConnected = results[1].status === "fulfilled";

    return {
        status: databaseConnected && redisConnected ? "UP" : "DOWN",
        services: {
            database: {
                status: databaseConnected ? "UP" : "DOWN"
            },
            redis: {
                status: redisConnected ? "UP" : "DOWN"
            }
        },
        timestamp: new Date().toISOString()
    };
}

// HTTP Server
const server = http.createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");

    if (req.url === "/health" && req.method === "GET") {
        const health = await checkHealth();

        const statusCode = health.status === "UP" ? 200 : 503;

        res.writeHead(statusCode);
        return res.end(JSON.stringify(health, null, 2));
    }

    if (req.url === "/" && req.method === "GET") {
        res.writeHead(200);
        return res.end(JSON.stringify({
            message: "Node.js server is running"
        }));
    }

    res.writeHead(404);
    res.end(JSON.stringify({
        status: "ERROR",
        message: "Route not found"
    }));
});

// Start application
async function startServer() {
    try {
        await redis.connect();

        console.log("Redis connected successfully");

        server.listen(PORT, "0.0.0.0", () => {
            console.log(`Server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Failed to connect to Redis:", error.message);
        process.exit(1);
    }
}

// Graceful shutdown
async function shutdown() {
    console.log("Shutting down server...");

    server.close(async () => {
        try {
            if (redis.isOpen) {
                await redis.quit();
            }

            await db.end();

            console.log("Connections closed");
            process.exit(0);
        } catch (error) {
            console.error("Shutdown error:", error.message);
            process.exit(1);
        }
    });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

startServer();
