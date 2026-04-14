const map = L.map("map").setView([31.5, 34.4], 12);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png").addTo(map);

const API_URL = "http://localhost:5000/api/services";
const AUTH_URL = "http://localhost:5000/api/auth";
const REPORTS_URL = "http://localhost:5000/api/reports";
const markersGroup = L.layerGroup().addTo(map);
let userMarker = null;
let userLocation = null;
let routeLayer = null;
const servicesById = new Map();
let authToken = localStorage.getItem("authToken") || "";
let currentRole = localStorage.getItem("userRole") || "";
let currentDisplayName = localStorage.getItem("displayName") || "";
const reportReasonLabels = {
  not_working: "الخدمة لا تعمل",
  removed: "الخدمة أُلغيت",
  other: "سبب آخر"
};

const icons = {
  water: L.icon({ iconUrl: "https://cdn-icons-png.flaticon.com/512/3105/3105807.png", iconSize: [35, 35] }),
  bakery: L.icon({ iconUrl: "https://cdn-icons-png.flaticon.com/512/3014/3014534.png", iconSize: [35, 35] }),
  medical: L.icon({ iconUrl: "https://cdn-icons-png.flaticon.com/512/2764/2764442.png", iconSize: [35, 35] }),
  user: L.icon({ iconUrl: "https://cdn-icons-png.flaticon.com/512/149/149060.png", iconSize: [30, 30] })
};

function getStatusLabel(status) {
  return status === "working" ? "يعمل" : "لا يعمل";
}

function renderStars(avgRating) {
  const rounded = Math.round(avgRating);
  let stars = "";
  for (let i = 1; i <= 5; i += 1) {
    stars += i <= rounded ? "★" : "☆";
  }
  return stars;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

function calculateDistanceKm(lat1, lng1, lat2, lng2) {
  const earthRadiusKm = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

function formatDistance(distanceKm) {
  if (!Number.isFinite(distanceKm)) {
    return "غير متاحة";
  }

  if (distanceKm < 1) {
    return `${Math.round(distanceKm * 1000)} متر`;
  }

  return `${distanceKm.toFixed(2)} كم`;
}

function formatTimeAgo(isoDate) {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "غير متاح";
  }

  const diffSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSeconds < 60) {
    return "الآن";
  }

  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) {
    return `قبل ${minutes} دقيقة`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `قبل ${hours} ساعة`;
  }

  const days = Math.floor(hours / 24);
  if (days < 30) {
    return `قبل ${days} يوم`;
  }

  const months = Math.floor(days / 30);
  if (months < 12) {
    return `قبل ${months} شهر`;
  }

  const years = Math.floor(months / 12);
  return `قبل ${years} سنة`;
}

function clearRoute() {
  if (routeLayer) {
    map.removeLayer(routeLayer);
    routeLayer = null;
  }
}

function isAdmin() {
  return currentRole === "admin";
}

function updateAuthStatus() {
  const authStatusEl = document.getElementById("authStatus");
  const authToggleBtn = document.getElementById("authToggleBtn");
  const reportsSection = document.getElementById("reportsSection");
  const reportsList = document.getElementById("reportsList");
  if (!authStatusEl) {
    return;
  }

  if (!authToken) {
    authStatusEl.textContent = "غير مسجل الدخول";
    authStatusEl.classList.remove("auth-status--admin");
    if (authToggleBtn) {
      authToggleBtn.textContent = "تسجيل دخول المدير";
    }
    if (reportsSection) {
      reportsSection.classList.add("d-none");
    }
    if (reportsList) {
      reportsList.textContent = "لا توجد بلاغات مفتوحة.";
    }
    return;
  }

  const roleLabel = isAdmin() ? "مدير" : "مستخدم";
  const nameLabel = currentDisplayName || "مستخدم";
  authStatusEl.textContent = `مسجل: ${nameLabel} (${roleLabel})`;
  authStatusEl.classList.toggle("auth-status--admin", isAdmin());
  if (authToggleBtn) {
    authToggleBtn.textContent = "خروج المدير";
  }

  if (reportsSection) {
    if (isAdmin()) {
      reportsSection.classList.remove("d-none");
      loadReports();
    } else {
      reportsSection.classList.add("d-none");
    }
  }
}

function setAuthSession({ token, role, displayName }) {
  authToken = token || "";
  currentRole = role || "";
  currentDisplayName = displayName || "";

  if (authToken) {
    localStorage.setItem("authToken", authToken);
    localStorage.setItem("userRole", currentRole);
    localStorage.setItem("displayName", currentDisplayName);
  } else {
    localStorage.removeItem("authToken");
    localStorage.removeItem("userRole");
    localStorage.removeItem("displayName");
  }

  updateAuthStatus();
}

function getAuthHeaders() {
  if (!authToken) {
    return {};
  }

  return { Authorization: `Bearer ${authToken}` };
}

function getReportReasonLabel(reason) {
  return reportReasonLabels[reason] || reportReasonLabels.other;
}

async function submitReport(serviceId) {
  const reasonInput = prompt(
    "اختَر سبب البلاغ:\n1 = الخدمة لا تعمل\n2 = الخدمة أُلغيت\n3 = سبب آخر",
    "1"
  );

  if (reasonInput === null) {
    return;
  }

  let reason = "not_working";
  if (reasonInput.trim() === "2") {
    reason = "removed";
  } else if (reasonInput.trim() === "3") {
    reason = "other";
  }

  const detailsInput = prompt("تفاصيل إضافية (اختياري):", "") || "";

  try {
    const res = await fetch(`${API_URL}/${serviceId}/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason, details: detailsInput })
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload.error || "فشل إرسال البلاغ");
    }

    alert("تم إرسال البلاغ للإدارة.");
    if (isAdmin()) {
      await loadReports();
    }
  } catch (error) {
    alert(error.message || "فشل إرسال البلاغ");
  }
}

async function resolveReport(reportId) {
  if (!isAdmin()) {
    return;
  }

  try {
    const res = await fetch(`${REPORTS_URL}/${reportId}/resolve`, {
      method: "PATCH",
      headers: { ...getAuthHeaders() }
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload.error || "فشل تحديث البلاغ");
    }
    await loadReports();
  } catch (error) {
    alert(error.message || "فشل تحديث البلاغ");
  }
}

async function deleteServiceFromReport(serviceId) {
  if (!isAdmin()) {
    return;
  }

  try {
    await deleteService(serviceId, false);
    await loadReports();
    await loadServices();
  } catch (error) {
    alert(error.message || "فشل حذف الخدمة من البلاغ");
  }
}

async function loadReports() {
  const reportsList = document.getElementById("reportsList");
  if (!reportsList || !isAdmin()) {
    return;
  }

  reportsList.textContent = "جاري تحميل البلاغات...";

  try {
    const res = await fetch(REPORTS_URL, {
      headers: { ...getAuthHeaders() }
    });
    const payload = await res.json().catch(() => []);
    if (!res.ok) {
      throw new Error(payload.error || "فشل تحميل البلاغات");
    }

    if (!Array.isArray(payload) || payload.length === 0) {
      reportsList.textContent = "لا توجد بلاغات مفتوحة.";
      return;
    }

    reportsList.innerHTML = payload
      .map((report) => {
        const service = report.Service || {};
        const safeServiceName = escapeHtml(service.name || "خدمة غير معروفة");
        const reasonLabel = escapeHtml(getReportReasonLabel(report.reason));
        const detailsLabel = report.details ? `<div class="small text-muted">تفاصيل: ${escapeHtml(report.details)}</div>` : "";
        const reportTime = escapeHtml(formatTimeAgo(report.createdAt));
        return `
          <div class="report-item mb-2">
            <div><strong>${safeServiceName}</strong></div>
            <div class="small">السبب: ${reasonLabel}</div>
            ${detailsLabel}
            <div class="small text-muted mb-1">أُرسل: ${reportTime}</div>
            <div class="d-flex gap-1">
              <button class="btn btn-sm btn-danger" onclick="deleteServiceFromReport(${service.id})">حذف الخدمة</button>
              <button class="btn btn-sm btn-outline-secondary" onclick="resolveReport(${report.id})">تمت المعالجة</button>
            </div>
          </div>
        `;
      })
      .join("");
  } catch (error) {
    reportsList.textContent = "تعذر تحميل البلاغات.";
  }
}

async function login() {
  const username = document.getElementById("loginUsername").value.trim();
  const password = document.getElementById("loginPassword").value;

  if (!username || !password) {
    alert("أدخل اسم المستخدم وكلمة المرور.");
    return;
  }

  try {
    const res = await fetch(`${AUTH_URL}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password })
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload.error || "فشل تسجيل الدخول");
    }

    setAuthSession(payload);
    document.getElementById("loginPassword").value = "";
    closeAuthModal();
    alert("تم تسجيل الدخول بنجاح");
    await loadServices();
  } catch (error) {
    alert(error.message || "فشل تسجيل الدخول");
  }
}

function openAuthModal() {
  const modal = document.getElementById("authModal");
  if (!modal) {
    return;
  }

  modal.classList.add("auth-modal--open");
  modal.setAttribute("aria-hidden", "false");
  const usernameInput = document.getElementById("loginUsername");
  if (usernameInput) {
    usernameInput.focus();
  }
}

function closeAuthModal() {
  const modal = document.getElementById("authModal");
  if (!modal) {
    return;
  }

  modal.classList.remove("auth-modal--open");
  modal.setAttribute("aria-hidden", "true");
}

function handleAuthButton() {
  if (authToken) {
    logout();
    return;
  }

  openAuthModal();
}

async function logout() {
  try {
    if (authToken) {
      await fetch(`${AUTH_URL}/logout`, {
        method: "POST",
        headers: { ...getAuthHeaders() }
      });
    }
  } catch (error) {
    console.error(error);
  } finally {
    setAuthSession({ token: "", role: "", displayName: "" });
    alert("تم تسجيل الخروج");
    await loadServices();
  }
}

async function showRoute(serviceId) {
  if (!userLocation) {
    alert("حدّد موقعك أولاً لعرض الطريق.");
    return;
  }

  const service = servicesById.get(Number(serviceId));
  if (!service) {
    alert("تعذر العثور على الخدمة المطلوبة.");
    return;
  }

  clearRoute();

  const fallbackRoute = () => {
    routeLayer = L.polyline(
      [
        [userLocation.lat, userLocation.lng],
        [service.lat, service.lng]
      ],
      {
        color: "#0d6efd",
        weight: 4,
        dashArray: "8,8",
        lineJoin: "round"
      }
    ).addTo(map);

    map.fitBounds(routeLayer.getBounds(), { padding: [45, 45] });
  };

  try {
    const start = `${userLocation.lng},${userLocation.lat}`;
    const end = `${service.lng},${service.lat}`;
    const routeApi = `https://router.project-osrm.org/route/v1/driving/${start};${end}?overview=full&geometries=geojson`;
    const res = await fetch(routeApi);

    if (!res.ok) {
      throw new Error("Route API request failed");
    }

    const payload = await res.json();
    const geometry = payload?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(geometry) || geometry.length === 0) {
      throw new Error("No route geometry");
    }

    const latLngs = geometry.map(([lng, lat]) => [lat, lng]);
    routeLayer = L.polyline(latLngs, {
      color: "#0d6efd",
      weight: 5,
      opacity: 0.9,
      lineJoin: "round"
    }).addTo(map);

    map.fitBounds(routeLayer.getBounds(), { padding: [45, 45] });
  } catch (error) {
    fallbackRoute();
    alert("تعذر تحميل مسار الشوارع الآن، تم عرض خط مباشر مؤقتًا.");
  }
}

function locateMe() {
  if (!navigator.geolocation) {
    alert("Your browser does not support geolocation.");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      document.getElementById("newLat").value = latitude;
      document.getElementById("newLng").value = longitude;
      userLocation = { lat: latitude, lng: longitude };
      map.setView([latitude, longitude], 15);

      if (userMarker) {
        map.removeLayer(userMarker);
      }

      userMarker = L.marker([latitude, longitude], { icon: icons.user }).addTo(map);
      document.getElementById("locateBtn").innerText = "تم تحديد الموقع";
      loadServices();
    },
    () => {
      alert("تعذر الوصول إلى الموقع. فعّل إذن الموقع وحاول مجددًا.");
    }
  );
}

async function addService() {
  const data = {
    name: document.getElementById("newName").value,
    type: document.getElementById("newType").value,
    lat: document.getElementById("newLat").value,
    lng: document.getElementById("newLng").value
  };

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });

    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || "فشلت إضافة الخدمة");
    }

    alert("تمت إضافة الخدمة");
    await loadServices();
  } catch (error) {
    alert(error.message || "فشلت إضافة الخدمة");
  }
}

async function loadServices() {
  const type = document.getElementById("filterType").value;
  const q = document.getElementById("searchName").value.trim();
  const sortBy = document.getElementById("sortBy").value;

  try {
    const params = new URLSearchParams();
    if (type) {
      params.set("type", type);
    }
    if (q) {
      params.set("q", q);
    }

    const query = params.toString() ? `?${params.toString()}` : "";
    const res = await fetch(`${API_URL}${query}`);

    if (!res.ok) {
      throw new Error("فشل تحميل الخدمات");
    }

    const data = await res.json();
    markersGroup.clearLayers();
    clearRoute();
    servicesById.clear();

    const preparedServices = data
      .map((s) => ({
        ...s,
        lat: Number.parseFloat(s.lat),
        lng: Number.parseFloat(s.lng)
      }))
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));

    if (sortBy === "nearest" && userLocation) {
      preparedServices.sort(
        (a, b) =>
          calculateDistanceKm(userLocation.lat, userLocation.lng, a.lat, a.lng) -
          calculateDistanceKm(userLocation.lat, userLocation.lng, b.lat, b.lng)
      );
    }

    preparedServices.forEach((s) => {
      const { lat, lng } = s;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return;
      }

      servicesById.set(Number(s.id), s);

      const safeStatus = s.status === "working" ? "working" : "stopped";
      const avgRating = Number.parseFloat(s.avgRating) || 0;
      const ratingsCount = Number.parseInt(s.ratingsCount, 10) || 0;
      const marker = L.marker([lat, lng], {
        icon: icons[s.type] || icons.water,
        opacity: safeStatus === "working" ? 1 : 0.4
      }).addTo(markersGroup);

      const safeName = escapeHtml(s.name || "بدون اسم");
      const statusLabel = getStatusLabel(safeStatus);
      const starsLabel = renderStars(avgRating);
      const distanceLabel = userLocation
        ? formatDistance(calculateDistanceKm(userLocation.lat, userLocation.lng, lat, lng))
        : "حدّد موقعك لعرض المسافة";
      const lastUpdateLabel = formatTimeAgo(s.updatedAt);
      marker.bindPopup(`
        <div class="text-center">
          <h6>${safeName}</h6>
          <div class="small mb-2">الحالة: <strong>${statusLabel}</strong></div>
          <div class="small mb-2">المسافة منك: <strong>${distanceLabel}</strong></div>
          <div class="small mb-2">آخر تحديث: <strong>${lastUpdateLabel}</strong></div>
          <div class="small mb-2">التقييم: <span class="stars">${starsLabel}</span> (${avgRating.toFixed(1)} / 5)</div>
          <div class="small mb-2">عدد التقييمات: ${ratingsCount}</div>
          <div class="d-flex gap-1 justify-content-center mb-2">
            <button onclick="rateService(${s.id}, 1)" class="btn btn-sm btn-outline-secondary">1★</button>
            <button onclick="rateService(${s.id}, 2)" class="btn btn-sm btn-outline-secondary">2★</button>
            <button onclick="rateService(${s.id}, 3)" class="btn btn-sm btn-outline-secondary">3★</button>
            <button onclick="rateService(${s.id}, 4)" class="btn btn-sm btn-outline-secondary">4★</button>
            <button onclick="rateService(${s.id}, 5)" class="btn btn-sm btn-outline-secondary">5★</button>
          </div>
          <button onclick="showRoute(${s.id})" class="btn btn-sm btn-outline-primary">عرض الطريق</button>
          <button onclick="submitReport(${s.id})" class="btn btn-sm btn-outline-dark">إبلاغ</button>
          ${
            isAdmin()
              ? `<button onclick="toggleStatus(${s.id}, '${safeStatus}')" class="btn btn-sm btn-warning">تبديل الحالة</button>
                 <button onclick="deleteService(${s.id})" class="btn btn-sm btn-danger">حذف</button>`
              : `<div class="small text-muted mt-2">تسجيل مدير مطلوب للحذف وتبديل الحالة</div>`
          }
        </div>
      `);
    });
  } catch (error) {
    console.error(error);
    alert("فشل تحميل الخدمات");
  }
}

async function deleteService(id, shouldReload = true) {
  if (!isAdmin()) {
    alert("هذه العملية متاحة للمدير فقط.");
    return;
  }

  try {
    const res = await fetch(`${API_URL}/${id}`, {
      method: "DELETE",
      headers: { ...getAuthHeaders() }
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || "فشلت عملية الحذف");
    }
    if (shouldReload) {
      await loadServices();
      await loadReports();
    }
  } catch (error) {
    if (shouldReload) {
      alert(error.message || "فشلت عملية الحذف");
    } else {
      throw error;
    }
  }
}

async function toggleStatus(id, status) {
  if (!isAdmin()) {
    alert("هذه العملية متاحة للمدير فقط.");
    return;
  }

  const newStatus = status === "working" ? "stopped" : "working";

  try {
    const res = await fetch(`${API_URL}/${id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders()
      },
      body: JSON.stringify({ status: newStatus })
    });

    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || "فشل تحديث الحالة");
    }

    await loadServices();
  } catch (error) {
    alert(error.message || "فشل تحديث الحالة");
  }
}

async function rateService(id, value) {
  try {
    const res = await fetch(`${API_URL}/${id}/ratings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value })
    });

    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || "فشل إضافة التقييم");
    }

    await loadServices();
  } catch (error) {
    alert(error.message || "فشل إضافة التقييم");
  }
}

async function restoreSession() {
  if (!authToken) {
    updateAuthStatus();
    return;
  }

  try {
    const res = await fetch(`${AUTH_URL}/me`, { headers: { ...getAuthHeaders() } });
    if (!res.ok) {
      throw new Error("Invalid session");
    }

    const payload = await res.json();
    currentRole = payload.role || "";
    currentDisplayName = payload.displayName || "";
    localStorage.setItem("userRole", currentRole);
    localStorage.setItem("displayName", currentDisplayName);
    updateAuthStatus();
  } catch (error) {
    setAuthSession({ token: "", role: "", displayName: "" });
  }
}

document.addEventListener("click", (event) => {
  const modal = document.getElementById("authModal");
  if (!modal || !modal.classList.contains("auth-modal--open")) {
    return;
  }

  if (event.target === modal) {
    closeAuthModal();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeAuthModal();
  }
});

restoreSession().then(loadServices);
