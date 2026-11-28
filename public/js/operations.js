// RAC Inventory - Operations Page JavaScript
// This file handles Production, Demand, and Sales entry modals

let productsData = [];
let locationsData = [];
let customersData = [];
let vehiclesData = [];
let driversData = [];

// Show/hide decimals on quantities (shared with the Dashboard, remembered in this browser)
let showDecimals = true;
try {
  showDecimals = localStorage.getItem("racShowDecimals") !== "false";
} catch (e) {}

function fmtQty(value) {
  const dp = showDecimals ? 2 : 0;
  return parseFloat(value || 0).toLocaleString("en-AU", {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  });
}

function updateDecimalsButton() {
  const btn = document.getElementById("toggleDecimals");
  if (btn) btn.textContent = showDecimals ? "Hide decimals" : "Show decimals";
}

function toggleDecimals() {
  showDecimals = !showDecimals;
  try {
    localStorage.setItem("racShowDecimals", String(showDecimals));
  } catch (e) {}
  updateDecimalsButton();
  displayMovements(allMovements);
  loadStats();
}

// Initialize on page load
document.addEventListener("DOMContentLoaded", async function () {
  setDefaultDate();
  updateDecimalsButton();
  await loadDropdowns();
  populateCustomerFilter();
  await loadStats();
  await loadRecentMovementsWithFilter();
  setupSaleProductListener();
  setupSalesVehicleListener();

  // Only wire up old production modal listeners if the elements exist
  // (they no longer exist in the updated operations.html — new production run modal is used instead)
  const productionProductSelect = document.getElementById("productionProduct");
  const productionCostInput = document.getElementById("productionCost");
  const productionLocationSelect = document.getElementById("productionLocation");

  if (productionProductSelect && productionLocationSelect) {
    productionProductSelect.addEventListener("change", async (e) => {
      const selectedOption = e.target.options[e.target.selectedIndex];

      if (selectedOption.dataset.cost && productionCostInput) {
        productionCostInput.value = selectedOption.dataset.cost;
      }

      const productId = e.target.value;
      if (productId) {
        try {
          const response = await fetch(`/api/locations/suggest/${productId}`);
          const data = await response.json();

          if (data.suggested && data.location) {
            productionLocationSelect.value = String(data.location.location_id);
            console.log(`✓ ${data.message}`);
          } else {
            console.log(`No stockpile assigned yet for this product`);
          }
        } catch (error) {
          console.error("Error getting suggested location:", error);
        }
      }
    });
  }
});

// Set default dates to today
function setDefaultDate() {
  const today = new Date().toISOString().split("T")[0];
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const movDateFrom = document.getElementById("movDateFrom");
  const movDateTo = document.getElementById("movDateTo");
  if (movDateFrom && !movDateFrom.value) movDateFrom.value = sevenDaysAgo;
  if (movDateTo && !movDateTo.value) movDateTo.value = today;
  const productionDate = document.getElementById("productionDate");
  const saleDate = document.getElementById("saleDate");
  const demandDate = document.getElementById("demandDate");
  if (productionDate) productionDate.value = today;
  if (saleDate) saleDate.value = today;
  const saleTime = document.getElementById("saleTime");
  if (saleTime) saleTime.value = new Date().toTimeString().slice(0, 5); // HH:MM
  if (demandDate) demandDate.value = today;
}

// Load all dropdowns
async function loadDropdowns() {
  try {
    // Load products (active only — "deleted" items are soft-deleted with
    // is_active=false so old dockets keep their history; without this filter
    // deactivated entries still appear in the entry dropdowns)
    const productsRes = await fetch("/api/products?is_active=true");
    productsData = await productsRes.json();
    const productSelects = [
      document.getElementById("productionProduct"),
      document.getElementById("saleProduct"),
    ];
    if (document.getElementById("demandProduct")) {
      productSelects.push(document.getElementById("demandProduct"));
    }

    productsData.forEach((product) => {
      productSelects.forEach((select) => {
        if (select) {
          const option = new Option(product.product_name, product.product_id);
          option.dataset.cost = product.standard_cost;
          option.dataset.price = product.current_price;
          select.add(option);
        }
      });
    });

    // Load locations
    const locationsRes = await fetch("/api/locations");
    locationsData = await locationsRes.json();

    // Load production locations (old modal — may not exist)
    const productionLocationSelect = document.getElementById("productionLocation");
    if (productionLocationSelect) {
      locationsData.forEach((location) => {
        productionLocationSelect.add(
          new Option(location.location_name, location.location_id)
        );
      });
    }

    // Load sale locations using the smart function
    await loadStockpileDropdown(null, "saleLocation");

    // Load customers (active only)
    const customersRes = await fetch("/api/customers?is_active=true");
    customersData = await customersRes.json();
    const customerSelects = [document.getElementById("saleCustomer")];
    if (document.getElementById("demandCustomer")) {
      customerSelects.push(document.getElementById("demandCustomer"));
    }

    customersData.forEach((customer) => {
      customerSelects.forEach((select) => {
        if (select) {
          select.add(new Option(customer.customer_name, customer.customer_id));
        }
      });
    });

    // Load vehicles (active only)
    const vehiclesRes = await fetch("/api/vehicles?is_active=true");
    vehiclesData = await vehiclesRes.json();
    const saleVehicleSelect = document.getElementById("saleVehicle");

    if (saleVehicleSelect) {
      vehiclesData.forEach((vehicle) => {
        saleVehicleSelect.add(
          new Option(
            `${vehicle.registration} - ${vehicle.vehicle_type}`,
            vehicle.vehicle_id
          )
        );
      });
    }

    // Load drivers (active only)
    const driversRes = await fetch("/api/drivers?is_active=true");
    driversData = await driversRes.json();
    const prodOperatorSelect = document.getElementById("productionOperator");
    const saleDriverSelect = document.getElementById("saleDriver");

    if (prodOperatorSelect) {
      const productionOperators = [
        { code: "RIA", name: "RIA" },
        { code: "RM", name: "RM" },
        { code: "RE", name: "RE" },
      ];
      productionOperators.forEach((operator) => {
        prodOperatorSelect.add(new Option(operator.name, operator.code));
      });
    }

    if (saleDriverSelect) {
      driversData.forEach((driver) => {
        saleDriverSelect.add(new Option(driver.driver_name, driver.driver_id));
      });
    }

    // Load carriers (active only — this was the "two Ben Halls" bug)
    const carriersResponse = await fetch("/api/carriers?is_active=true");
    const carriers = await carriersResponse.json();
    const carrierSelect = document.getElementById("saleCarrier");
    if (carrierSelect) {
      carriers.forEach((carrier) => {
        const option = document.createElement("option");
        option.value = carrier.carrier_id;
        option.textContent = carrier.carrier_name;
        carrierSelect.appendChild(option);
      });
    }

    // Load deliveries
    const deliveriesRes = await fetch("/api/deliveries/active");
    const deliveriesData = await deliveriesRes.json();
    const saleDeliverySelect = document.getElementById("saleDelivery");
    if (saleDeliverySelect) {
      deliveriesData
        .filter((d) => d.is_active)
        .forEach((delivery) => {
          saleDeliverySelect.add(
            new Option(delivery.delivery_name, delivery.delivery_id)
          );
        });
    }

    // Set active counts
    const activeVehiclesEl = document.getElementById("activeVehicles");
    const activeOperatorsEl = document.getElementById("activeOperators");
    if (activeVehiclesEl) activeVehiclesEl.textContent = vehiclesData.length;
    if (activeOperatorsEl) activeOperatorsEl.textContent = driversData.length;

    // Load price lists
    const priceListsRes = await fetch("/api/price-lists/active");
    const priceListsData = await priceListsRes.json();
    const salePriceListSelect = document.getElementById("salePriceList");
    if (salePriceListSelect) {
      salePriceListSelect.innerHTML = "";
      priceListsData.forEach((pl) => {
        const isDefault = !!pl.is_default;
        // 3rd arg marks it the "factory default" so it survives salesForm.reset();
        // 4th arg selects it right now. Both point at whichever list has is_default = true.
        const option = new Option(pl.price_list_name, pl.price_list_id, isDefault, isDefault);
        salePriceListSelect.add(option);
      });
    }
  } catch (error) {
    console.error("Error loading dropdowns:", error);
  }
}

// Reusable function to load stockpile dropdown with optional product filter
async function loadStockpileDropdown(
  productId = null,
  targetSelectId = "saleLocation"
) {
  const saleFromSelect = document.getElementById(targetSelectId);

  if (!saleFromSelect) {
    return;
  }

  saleFromSelect.innerHTML = '<option value="">Select From Stockpile</option>';

  try {
    if (productId) {
      const stockRes = await fetch(`/api/stock/by-product/${productId}`);
      const stockData = await stockRes.json();

      const locationsWithStock = stockData.stock_locations || [];

      if (locationsWithStock.length > 0) {
        locationsWithStock.forEach((stock) => {
          const qty = parseFloat(stock.quantity) || 0;
          saleFromSelect.add(
            new Option(
              `${stock.location_name} (${qty.toFixed(2)}t available)`,
              stock.location_id
            )
          );
        });

        if (locationsWithStock.length === 1) {
          saleFromSelect.value = locationsWithStock[0].location_id;
        }
        return;
      }
    }

    const locationsRes = await fetch(
      "/api/locations?location_type=STOCKPILE&is_active=true"
    );
    const locations = await locationsRes.json();

    locations.forEach((location) => {
      saleFromSelect.add(
        new Option(location.location_name, location.location_id)
      );
    });
  } catch (error) {
    console.error("Error loading stockpile dropdown:", error);
  }
}

// When sale product changes, filter stockpile locations
function setupSaleProductListener() {
  const saleProductSelect = document.getElementById("saleProduct");

  if (saleProductSelect) {
    saleProductSelect.addEventListener("change", async (e) => {
      const productId = e.target.value;
      if (productId) {
        await loadStockpileDropdown(productId, "saleLocation");
        updateSalePrice();
      }
    });
  }
}

// Load today's stats
async function loadStats() {
  try {
    const today = new Date().toISOString().split("T")[0];

    const prodRes = await fetch(
      `/api/movements?movement_type=PRODUCTION&date_from=${today}&date_to=${today}`
    );
    const prodData = await prodRes.json();
    const prodTotal = prodData.reduce(
      (sum, item) => sum + parseFloat(item.quantity),
      0
    );

    const salesRes = await fetch(
      `/api/movements?movement_type=SALES&date_from=${today}&date_to=${today}`
    );
    const salesData = await salesRes.json();
    const salesTotal = salesData.reduce(
      (sum, item) => sum + Math.abs(parseFloat(item.quantity)),
      0
    );

    const todayProdElement = document.getElementById("todayProduction");
    const todaySalesElement = document.getElementById("todaySales");

    if (todayProdElement) todayProdElement.textContent = fmtQty(prodTotal) + " t";
    if (todaySalesElement) todaySalesElement.textContent = fmtQty(salesTotal) + " t";
  } catch (error) {
    console.error("Error loading stats:", error);
  }
}

// Load recent movements
async function loadRecentMovements() {
  try {
    const response = await fetch("/api/movements?limit=10");
    const movements = await response.json();

    const container = document.getElementById("movementsTableContainer");
    if (!container) return;

    let table = container.querySelector("table");
    if (!table) {
      container.innerHTML = `
        <table class="movements-table">
          <thead>
            <tr>
              <th>Sale Date</th><th>Entered</th><th>Type</th><th>Product</th><th>Customer</th>
              <th>Docket #</th><th>Location</th><th class="text-right">Quantity</th>
              <th>Reference</th><th></th><th></th>
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      `;
      table = container.querySelector("table");
    }

    const tbody = table.querySelector("tbody");
    tbody.innerHTML = "";

    movements.forEach((movement) => {
      const row = document.createElement("tr");
     const movementDateTime = new Date(movement.movement_date);
    const dateStr = movementDateTime.toLocaleDateString("en-AU", { day: "2-digit", month: "short" });
    const timeStr = movementDateTime.toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" });
    const enteredDateTime = movement.created_at ? new Date(movement.created_at) : null;
    const enteredDateStr = enteredDateTime
      ? enteredDateTime.toLocaleDateString("en-AU", { day: "2-digit", month: "short" })
      : "-";
    const isLateEntry = movement.movement_type === "SALES" && enteredDateTime
      && movementDateTime.toDateString() !== enteredDateTime.toDateString();

      let badgeClass = "badge-primary";
      if (movement.movement_type === "PRODUCTION") badgeClass = "badge-success";
      if (movement.movement_type === "SALES") badgeClass = "badge-info";
      if (movement.movement_type === "ADJUSTMENT") badgeClass = "badge-warning";
      if (movement.movement_type === "DEMAND") badgeClass = "badge-secondary";
      if (movement.movement_type === "EDIT") badgeClass = "badge-purple";
      if (movement.movement_type === "CANCEL") badgeClass = "badge-danger";
      if (movement.movement_type === "TRANSFER") badgeClass = "badge-info-dark";

      row.innerHTML = `
        <td>${dateStr} <small class="text-muted">${timeStr}</small></td>
        <td><span class="badge ${badgeClass}">${movement.movement_type}</span></td>
        <td>${movement.product_name || "-"}</td>
        <td>${movement.customer_name || "-"}</td>
        <td>${
        movement.docket_number
          ? (movement.movement_type === 'SALES'
              ? `<a href="/weighbridge-delivery-docket.html?docket=${movement.docket_number}" target="_blank" style="color:#007bff;text-decoration:none;">${movement.docket_number}</a>`
              : `<a href="#" onclick="openMovementReview(${movement.movement_id});return false;" style="color:#007bff;text-decoration:none;">${movement.docket_number}</a>`)
          : "-"
      }</td>
        <td>${movement.to_location_name || movement.from_location_name || "-"}</td>
        <td class="text-right">${fmtQty(movement.quantity)}t</td>
        <td class="text-muted">${movement.reference_number || "-"}</td>
      `;

      tbody.appendChild(row);
    });
  } catch (error) {
    console.error("Error loading recent movements:", error);
  }
}

// ============================================
// PRODUCTION MODAL (legacy — kept for compatibility)
// ============================================
function openProductionModal() {
  const modal = document.getElementById("productionModal");
  if (modal) {
    modal.style.display = "flex";
    document.getElementById("productionForm").reset();
    setDefaultDate();
  }
}

function closeProductionModal() {
  const modal = document.getElementById("productionModal");
  if (modal) modal.style.display = "none";
}

async function saveProduction() {
  const formData = {
    movement_date: new Date().toISOString(),
    product_id: document.getElementById("productionProduct").value,
    to_location_id: document.getElementById("productionLocation").value,
    quantity: parseFloat(document.getElementById("productionQuantity").value),
    unit_cost: parseFloat(document.getElementById("productionCost").value),
    reference_number: document.getElementById("productionReference").value,
    notes: document.getElementById("productionNotes").value,
    created_by: document.getElementById("productionOperator").value || "system",
  };

  if (!formData.movement_date || !formData.product_id || !formData.to_location_id || !formData.quantity || !formData.unit_cost) {
    alert("Please fill in all required fields");
    return;
  }

  try {
    const response = await fetch("/api/movements/production", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(formData),
    });

    if (!response.ok) {
      const data = await response.json();
      alert(data.error || "Failed to save production");
      return;
    }

    alert("Production saved successfully!");
    closeProductionModal();
    await loadRecentMovementsWithFilter();
    await loadStats();
  } catch (error) {
    console.error("Error saving production:", error);
    alert("Error saving production");
  }
}

// ============================================
// DEMAND MODAL
// ============================================
function openDemandModal() {
  if (!document.getElementById("demandModal")) {
    alert("Demand entry feature not yet implemented");
    return;
  }
  document.getElementById("demandModal").style.display = "flex";
  document.getElementById("demandForm").reset();
  setDefaultDate();
}

function closeDemandModal() {
  if (document.getElementById("demandModal")) {
    document.getElementById("demandModal").style.display = "none";
  }
}

async function saveDemand() {
  const futureSaleDate = document.getElementById("demandDate").value;
  const userNotes = document.getElementById("demandNotes").value;
  const combinedNotes = `Requested delivery: ${futureSaleDate}${userNotes ? "\n" + userNotes : ""}`;

  const formData = {
    movement_date: new Date().toISOString(),
    product_id: document.getElementById("demandProduct").value,
    quantity: parseFloat(document.getElementById("demandQuantity").value),
    customer_id: document.getElementById("demandCustomer").value,
    po_number: document.getElementById("demandPO").value,
    reference_number: document.getElementById("demandReference").value,
    notes: combinedNotes,
  };

  if (!formData.movement_date || !formData.product_id || !formData.quantity || !formData.customer_id || !formData.po_number) {
    alert("Please fill in all required fields");
    return;
  }

  try {
    const response = await fetch("/api/movements/demand", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(formData),
    });

    if (!response.ok) {
      const error = await response.json();
      alert(error.error || "Failed to save demand");
      return;
    }

    alert("Demand saved successfully!");
    closeDemandModal();
    await loadRecentMovementsWithFilter();
    await loadStats();
  } catch (error) {
    console.error("Error saving demand:", error);
    alert("Error saving demand");
  }
}

// ============================================
// SALES MODAL
// ============================================
function openSalesModal() {
  document.getElementById("salesModal").style.display = "flex";
  document.getElementById("salesForm").reset();
  setDefaultDate();
  applyCustomerPickupLock("");   // ← add this: start with Destination unlocked
  loadDemandOrdersForSale();
}

function closeSalesModal() {
  document.getElementById("salesModal").style.display = "none";
}

async function updateSalePrice() {
  const productId = document.getElementById("saleProduct").value;
  const priceListId = document.getElementById("salePriceList").value;
  const priceInput = document.getElementById("salePrice");

  if (productId && priceListId) {
    try {
      const response = await fetch(`/api/price-lists/${priceListId}/prices/${productId}`);
      if (response.ok) {
        const data = await response.json();
        priceInput.value = parseFloat(data.price_per_tonne).toFixed(2);
        return;
      }
    } catch (error) {
      console.error("Error fetching price:", error);
    }
  }

  const selectedOption = document.getElementById("saleProduct").selectedOptions[0];
  if (selectedOption && selectedOption.dataset.price) {
    priceInput.value = selectedOption.dataset.price;
  } else {
    priceInput.value = "";
  }
}

async function updateSalePriceFromList() {
  await updateSalePrice();
}

function calculateNetWeight() {
  const grossWeight = parseFloat(document.getElementById("saleGrossWeight").value) || 0;
  const tareWeight = parseFloat(document.getElementById("saleTareWeight").value) || 0;
  const netWeight = grossWeight - tareWeight;
  const netWeightInput = document.getElementById("saleNetWeight");

  if (netWeight > 0) {
    netWeightInput.value = netWeight.toFixed(2);
    netWeightInput.style.color = "#28a745";
  } else if (grossWeight > 0 || tareWeight > 0) {
    netWeightInput.value = netWeight.toFixed(2);
    netWeightInput.style.color = "#dc3545";
  } else {
    netWeightInput.value = "";
    netWeightInput.style.color = "#000";
  }
}

async function saveSales() {
  const grossWeight = parseFloat(document.getElementById("saleGrossWeight").value) || 0;
  const tareWeight = parseFloat(document.getElementById("saleTareWeight").value) || 0;
  const netWeight = Math.round((grossWeight - tareWeight) * 100) / 100;

  const formData = {
    movement_date: (() => {
      const d = document.getElementById("saleDate").value;
      const t = document.getElementById("saleTime").value;      // "HH:MM"
      const now = new Date();
      const timePart = t ? `${t}:00` : now.toTimeString().split(' ')[0];
      return d ? new Date(`${d}T${timePart}`).toISOString() : now.toISOString();
    })(),
    product_id: document.getElementById("saleProduct").value,
    from_location_id: document.getElementById("saleLocation").value,
    gross_weight: grossWeight,
    tare_weight: tareWeight,
    quantity: netWeight,
    unit_price: parseFloat(document.getElementById("salePrice").value),
    customer_id: document.getElementById("saleCustomer").value,
    vehicle_id: document.getElementById("saleVehicle").value || null,
    driver_id: document.getElementById("saleDriver").value || null,
    delivery_id: document.getElementById("saleDelivery").value || null,
    trailer_count: document.getElementById("saleTrailerCount").value,
    del_ct: document.getElementById("saleDelCT").value || "TONNES",
    del_hours: document.getElementById("saleDelHours").value ? parseFloat(document.getElementById("saleDelHours").value) : null,
    carrier_id: document.getElementById("saleCarrier").value || null,
    price_list_id: document.getElementById("salePriceList").value || null,
    reference_number: document.getElementById("saleReference").value,
    demand_order_id: document.getElementById("saleDemandOrder").value || null,
    notes: document.getElementById("saleNotes").value,
  };

  if (netWeight <= 0) {
    alert("Net Weight must be positive. Check Gross and Tare weights.");
    return;
  }

  if (!formData.movement_date || !formData.product_id || !formData.from_location_id || !formData.quantity || !formData.unit_price || !formData.customer_id) {
    alert("Please fill in all required fields");
    return;
  }

  try {
    const response = await fetch("/api/movements/sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(formData),
    });

    if (!response.ok) {
      const error = await response.json();
      alert(error.error || "Failed to save sale");
      return;
    }

    const result = await response.json();
    const docketNumber = result.movement.docket_number;

    const tareWeightInput = document.getElementById("saleTareWeight");
    if (tareWeightInput.dataset.tareId) {
      await markTareAsUsed(tareWeightInput.dataset.tareId, docketNumber);
    }

    closeSalesModal();
    showDocketModal(docketNumber);
    await loadRecentMovementsWithFilter();
    await loadStats();
  } catch (error) {
    console.error("Error saving sale:", error);
    alert("Error saving sale");
  }
}

window.onclick = function (event) {
  if (event.target.classList.contains("modal")) {
    event.target.style.display = "none";
  }
};

function filterMovementsByType() {
  const filterValue = document.getElementById("movementTypeFilter")?.value.toUpperCase();
  const tbody = document.querySelector("#movementsTableContainer tbody");
  if (!tbody) return;
  const rows = tbody.querySelectorAll("tr");
  rows.forEach((row) => {
    if (!filterValue || filterValue === "ALL") {
      row.style.display = "";
    } else {
      const badge = row.querySelector("td:nth-child(2) .badge");
      if (badge) {
        row.style.display = badge.textContent.trim().toUpperCase() === filterValue ? "" : "none";
      }
    }
  });
}

// ============================================
// DOCKET ACTION MODAL
// ============================================
function showDocketModal(docketNumber) {
  const modalHTML = `
    <div id="docketActionModal" class="modal" style="display: flex;">
      <div class="modal-content" style="max-width: 500px;">
        <h2 style="margin-bottom: 20px;">✅ Sale Saved Successfully!</h2>
        <p style="font-size: 16px; margin-bottom: 30px;">
          Docket <strong>${docketNumber}</strong> has been created.
        </p>
        <div style="display: flex; gap: 15px; justify-content: center;">
          <button class="btn-primary" onclick="printDocket('${docketNumber}')">🖨️ Print Now</button>
          <button class="btn-secondary" onclick="viewDocket('${docketNumber}')">📄 View Docket</button>
          <button class="btn-secondary" onclick="closeDocketModal()">✕ Close</button>
        </div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML("beforeend", modalHTML);
}

function printDocket(docketNumber) {
  window.open(`/weighbridge-delivery-docket.html?docket=${docketNumber}&autoprint=true`, "_blank", "width=900,height=800");
  closeDocketModal();
}

function viewDocket(docketNumber) {
  window.open(`/weighbridge-delivery-docket.html?docket=${docketNumber}`, "_blank");
  closeDocketModal();
}

function closeDocketModal() {
  const modal = document.getElementById("docketActionModal");
  if (modal) modal.remove();
}

// ============================================
// FILTER MOVEMENTS
// ============================================
let allMovements = [];
let currentPage = 1;
const PAGE_SIZE = 100;

async function loadRecentMovementsWithFilter(page = 1) {
  try {
    currentPage = page;
    const dateFrom = document.getElementById("movDateFrom")?.value || "";
    const dateTo = document.getElementById("movDateTo")?.value || "";
    const customer = document.getElementById("customerFilter")?.value || "";
    const type = document.getElementById("typeFilter")?.value || "";
    const search = document.getElementById("searchMovements")?.value.trim() || "";
    const offset = (page - 1) * PAGE_SIZE;

    // Send ALL filters to the server so filtering happens BEFORE the page
    // limit is applied. If we filter in the browser after fetching only one
    // page, any match sitting beyond the first PAGE_SIZE rows is never fetched
    // and looks like it's "missing" from the results.
    let url = `/api/movements?limit=${PAGE_SIZE}&offset=${offset}`;
    if (dateFrom) url += `&date_from=${dateFrom}`;
    if (dateTo) url += `&date_to=${dateTo}`;
    if (customer) url += `&customer_name=${encodeURIComponent(customer)}`;
    if (type) url += `&movement_type=${encodeURIComponent(type)}`;
    if (search) url += `&search=${encodeURIComponent(search)}`;

    const response = await fetch(url);
    allMovements = await response.json();
    displayMovements(allMovements);
  } catch (error) {
    console.error("Error loading recent movements:", error);
  }
}

function resetAndReload() {
  loadRecentMovementsWithFilter(1);
}

// ============================================
// MOVEMENT REVIEW — shared read-only view for non-Sales RefNos
// (Sales keeps its own Weighbridge Docket page)
// ============================================
function openMovementReview(movementId) {
  const m = allMovements.find((x) => String(x.movement_id) === String(movementId));
  if (!m) {
    alert("Could not find that record in the current list. Try Refresh.");
    return;
  }

  const fmtDate = (d) => d ? new Date(d).toLocaleString("en-AU",
    { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";
  const money = (v) => (v === null || v === undefined || v === "") ? "-" : `$${parseFloat(v).toFixed(2)}`;
  const num = (v) => (v === null || v === undefined || v === "") ? "-" : parseFloat(v).toFixed(2);
  const txt = (v) => (v === null || v === undefined || v === "") ? "-" : v;
  // Show adjustments with their direction sign (from-only = decrease).
  const qtyText = (m.movement_type === "ADJUSTMENT" && m.quantity !== null && m.quantity !== undefined)
    ? ((m.from_location_id && !m.to_location_id ? "−" : "+") + num(m.quantity))
    : num(m.quantity);

  const rows = [
    ["RefNo", txt(m.docket_number)],
    ["Type", txt(m.movement_type)],
    ["Date", fmtDate(m.movement_date)],
    ["Product", txt(m.product_name)],
    ["From location", txt(m.from_location_name)],
    ["To location", txt(m.to_location_name)],
    ["Quantity (t)", qtyText],
    ["Unit cost", money(m.unit_cost)],
    ["Total cost", money(m.total_cost)],
    ["Customer", txt(m.customer_name)],
    ["Vehicle", txt(m.vehicle_registration)],
    ["Driver", txt(m.driver_name)],
    ["Reason", txt(m.reason)],
    ["Reference", txt(m.reference_number)],
    ["Notes", txt(m.notes)],
    ["Entered by", txt(m.created_by)],
    ["Entered at", fmtDate(m.created_at)],
  ];

  const alwaysShow = ["RefNo", "Type", "Date", "Quantity (t)"];
  const rowsHtml = rows
    .filter(([label, value]) => value !== "-" || alwaysShow.includes(label))
    .map(([label, value]) => `
      <tr>
        <td style="padding:6px 14px;color:#666;white-space:nowrap;vertical-align:top;font-weight:600;border-bottom:1px solid #f0f0f0;">${label}</td>
        <td style="padding:6px 14px;color:#111;border-bottom:1px solid #f0f0f0;">${value}</td>
      </tr>`)
    .join("");

  let modal = document.getElementById("movementReviewModal");
  if (modal) modal.remove();

  modal = document.createElement("div");
  modal.id = "movementReviewModal";
  modal.style.cssText = "display:flex;position:fixed;inset:0;background:rgba(0,0,0,0.5);align-items:center;justify-content:center;z-index:1000;";
  modal.innerHTML = `
    <div style="background:#fff;border-radius:10px;max-width:520px;width:92%;max-height:85vh;overflow:auto;box-shadow:0 10px 40px rgba(0,0,0,0.25);">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid #eee;">
        <h2 style="margin:0;font-size:18px;">Movement Review — ${txt(m.docket_number)}</h2>
        <button onclick="closeMovementReview()" style="border:none;background:none;font-size:22px;cursor:pointer;color:#888;">×</button>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:14px;">${rowsHtml}</table>
      <div style="padding:14px 20px;text-align:right;border-top:1px solid #eee;">
        <button onclick="closeMovementReview()" class="btn-secondary">Close</button>
      </div>
    </div>
  `;
  modal.addEventListener("click", (e) => { if (e.target === modal) closeMovementReview(); });
  document.body.appendChild(modal);
}

function closeMovementReview() {
  const modal = document.getElementById("movementReviewModal");
  if (modal) modal.remove();
}

function populateCustomerFilter() {
  const customerFilter = document.getElementById("customerFilter");
  if (!customerFilter) return;

  // Build from the FULL customer list (loaded once in loadDropdowns), not from
  // the movements currently on screen — otherwise the dropdown only ever lists
  // customers that happen to appear on the current page.
  const previous = customerFilter.value;
  const customers = [
    ...new Set((customersData || []).map((c) => c.customer_name).filter(Boolean)),
  ].sort();

  customerFilter.innerHTML = '<option value="">All Customers</option>';
  customers.forEach((customer) => {
    const option = document.createElement("option");
    option.value = customer;
    option.textContent = customer;
    customerFilter.appendChild(option);
  });
  customerFilter.value = previous; // keep the user's current selection
}

// Filtering now runs on the SERVER (see loadRecentMovementsWithFilter), so a
// change to any filter just re-fetches page 1 with those filters applied.
// Debounced so typing in the search box doesn't fire one request per keystroke.
let _filterDebounce = null;
function filterMovements() {
  clearTimeout(_filterDebounce);
  _filterDebounce = setTimeout(() => loadRecentMovementsWithFilter(1), 300);
}

function displayMovements(movements) {
  const container = document.getElementById("movementsTableContainer");
  if (!container) return;

  let table = container.querySelector("table");
  if (!table) {
    container.innerHTML = `
      <table class="movements-table">
        <thead>
          <tr>
            <th>Sale Date</th><th>Entered</th><th>Type</th><th>Product</th><th>Customer</th>
            <th>Docket #</th><th>Location</th><th class="text-right">Quantity</th>
            <th>Reference</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    `;
    table = container.querySelector("table");
  }

  const tbody = table.querySelector("tbody");
  tbody.innerHTML = "";

  if (movements.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align: center; padding: 20px; color: #999;">No movements found</td></tr>';
    return;
  }

  movements.forEach((movement) => {
    const row = document.createElement("tr");
    const movementDateTime = new Date(movement.movement_date);
    const dateStr = movementDateTime.toLocaleDateString("en-AU", { day: "2-digit", month: "short" });
    const timeStr = movementDateTime.toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" });
    const enteredDateTime = movement.created_at ? new Date(movement.created_at) : null;
    const enteredDateStr = enteredDateTime
      ? enteredDateTime.toLocaleDateString("en-AU", { day: "2-digit", month: "short" })
      : "-";
    const isLateEntry = movement.movement_type === "SALES" && enteredDateTime
      && movementDateTime.toDateString() !== enteredDateTime.toDateString();

    let badgeClass = "badge-primary";
    if (movement.movement_type === "PRODUCTION") badgeClass = "badge-success";
    if (movement.movement_type === "SALES") badgeClass = "badge-info";
    if (movement.movement_type === "ADJUSTMENT") badgeClass = "badge-warning";
    if (movement.movement_type === "DEMAND") badgeClass = "badge-secondary";
    if (movement.movement_type === "EDIT") badgeClass = "badge-purple";
    if (movement.movement_type === "CANCEL") badgeClass = "badge-danger";
    if (movement.movement_type === "TRANSFER") badgeClass = "badge-info-dark";

    // For ADJUSTMENTs the quantity is stored as an absolute value; the
    // direction lives in from/to location (from-only = decrease, to-only =
    // increase). Show an explicit +/− so a −600 can't be mistaken for a +600.
    let qtyDisplay = `${fmtQty(movement.quantity)}t`;
    if (movement.movement_type === "ADJUSTMENT") {
      const isDecrease = movement.from_location_id && !movement.to_location_id;
      const sign = isDecrease ? "−" : "+";
      const qtyColor = isDecrease ? "#dc2626" : "#16a34a";
      qtyDisplay = `<span style="color:${qtyColor};font-weight:600;">${sign}${fmtQty(movement.quantity)}t</span>`;
    }

    row.innerHTML = `
      <td>${dateStr} <small class="text-muted">${timeStr}</small></td>
      <td><small style="${isLateEntry ? 'color:#e67e22;font-weight:600;' : 'color:#999;'}">${movement.movement_type === 'SALES' ? enteredDateStr : '-'}</small></td>
      <td><span class="badge ${badgeClass}">${movement.movement_type}</span></td>

      <td>${movement.product_name || "-"}</td>
      <td>${movement.customer_name || "-"}</td>
      <td>${
        movement.docket_number
          ? (movement.movement_type === 'SALES'
              ? `<a href="/weighbridge-delivery-docket.html?docket=${movement.docket_number}" target="_blank" style="color:#007bff;text-decoration:none;">${movement.docket_number}</a>`
              : `<a href="#" onclick="openMovementReview(${movement.movement_id});return false;" style="color:#007bff;text-decoration:none;">${movement.docket_number}</a>`)
          : "-"
      }</td>
      <td>${movement.to_location_name || movement.from_location_name || "-"}</td>
      <td class="text-right">${qtyDisplay}</td>
      <td class="text-muted">${movement.reference_number || "-"}</td>
      <td>${movement.movement_type === 'SALES' && movement.del_ct === 'HOURS' && !movement.del_hours
        ? `<button class="btn-sm" style="background:#ff9800;color:#fff;border:none;border-radius:4px;padding:2px 8px;cursor:pointer;font-size:11px;" onclick="openHoursModal(${movement.movement_id}, '${movement.docket_number || ""}')">⏱️ Hours</button>`
        : movement.del_ct === 'HOURS' && movement.del_hours
          ? `<span style="color:#28a745;font-size:11px;">⏱️ ${movement.del_hours}h</span>`
          : movement.del_ct === 'SET' && movement.del_hours
            ? `<span style="color:#2196F3;font-size:11px;">💲 $${parseFloat(movement.del_hours).toFixed(0)}</span>`
            : ''}</td>
    `;
    tbody.appendChild(row);
  });

  // Pagination controls
  let paginationDiv = document.getElementById("movementsPagination");
  if (!paginationDiv) {
    paginationDiv = document.createElement("div");
    paginationDiv.id = "movementsPagination";
    paginationDiv.style.cssText = "display:flex;justify-content:space-between;align-items:center;padding:12px 0;margin-top:8px";
    container.appendChild(paginationDiv);
  }

  const hasPrev = currentPage > 1;
  // A full page came back (=PAGE_SIZE rows) means there is very likely a next
  // page. Base this on what the SERVER returned, not a client-side subset.
  const hasNext = allMovements.length === PAGE_SIZE;

  paginationDiv.innerHTML = `
    <button onclick="loadRecentMovementsWithFilter(${currentPage - 1})"
      style="padding:6px 16px;border:1px solid #ddd;border-radius:4px;background:${hasPrev ? '#fff' : '#f5f5f5'};color:${hasPrev ? '#333' : '#aaa'};cursor:${hasPrev ? 'pointer' : 'default'}"
      ${hasPrev ? '' : 'disabled'}>← Previous</button>
    <span style="color:#666;font-size:13px">Page ${currentPage}</span>
    <button onclick="loadRecentMovementsWithFilter(${currentPage + 1})"
      style="padding:6px 16px;border:1px solid #ddd;border-radius:4px;background:${hasNext ? '#fff' : '#f5f5f5'};color:${hasNext ? '#333' : '#aaa'};cursor:${hasNext ? 'pointer' : 'default'}"
      ${hasNext ? '' : 'disabled'}>Next →</button>
  `;
}

async function refreshMovements() {
  await loadRecentMovementsWithFilter();
}

// ============================================
// STOCK ADJUSTMENT / TRANSFER MODAL
// ============================================
function openAdjustmentModal() {
  document.getElementById("adjustmentModal").style.display = "flex";
  document.getElementById("adjustmentForm").reset();
  const today = new Date().toISOString().split("T")[0];
  document.getElementById("adjustmentDate").value = today;
  loadAdjustmentProducts();
  loadAdjustmentLocations();
}

function closeAdjustmentModal() {
  document.getElementById("adjustmentModal").style.display = "none";
}

function toggleAdjustmentType() {
  const type = document.getElementById("adjustmentType").value;
  const adjustmentFields = document.getElementById("adjustmentFields");
  const transferFields = document.getElementById("transferFields");

  if (type === "ADJUSTMENT") {
    adjustmentFields.style.display = "block";
    transferFields.style.display = "none";
  } else if (type === "TRANSFER") {
    adjustmentFields.style.display = "none";
    transferFields.style.display = "block";
  } else {
    adjustmentFields.style.display = "none";
    transferFields.style.display = "none";
  }
}

async function loadAdjustmentProducts() {
  try {
    const response = await fetch("/api/products?is_active=true");
    const products = await response.json();
    const adjustmentProductSelect = document.getElementById("adjustmentProduct");
    const transferProductSelect = document.getElementById("transferProduct");

    products.forEach((product) => {
      if (adjustmentProductSelect) adjustmentProductSelect.add(new Option(product.product_name, product.product_id));
      if (transferProductSelect) transferProductSelect.add(new Option(product.product_name, product.product_id));
    });
  } catch (error) {
    console.error("Error loading products:", error);
  }
}

async function loadAdjustmentLocations() {
  try {
    const response = await fetch("/api/locations?is_active=true");
    const locations = await response.json();
    const adjustmentLocationSelect = document.getElementById("adjustmentLocation");
    if (adjustmentLocationSelect) {
      locations.forEach((location) => {
        adjustmentLocationSelect.add(new Option(location.location_name, location.location_id));
      });
    }
  } catch (error) {
    console.error("Error loading locations:", error);
  }
}

async function loadTransferLocations() {
  const productId = document.getElementById("transferProduct").value;
  if (!productId) return;

  try {
    const stockRes = await fetch(`/api/stock/by-product/${productId}`);
    const stockData = await stockRes.json();
    const fromSelect = document.getElementById("transferFromLocation");
    const toSelect = document.getElementById("transferToLocation");

    fromSelect.innerHTML = '<option value="">Select From Location</option>';
    toSelect.innerHTML = '<option value="">Select To Location</option>';

    const locationsRes = await fetch("/api/locations?is_active=true");
    const allLocations = await locationsRes.json();
    const locationsWithStock = stockData.stock_locations || [];

    allLocations.forEach((location) => {
      const stock = locationsWithStock.find((s) => s.location_id === location.location_id);
      const qty = stock ? parseFloat(stock.quantity) || 0 : 0;
      if (qty > 0) {
        fromSelect.add(new Option(`${location.location_name} (${qty.toFixed(2)}t available)`, location.location_id));
      } else {
        fromSelect.add(new Option(location.location_name, location.location_id));
      }
    });

    allLocations.forEach((location) => {
      toSelect.add(new Option(location.location_name, location.location_id));
    });
  } catch (error) {
    console.error("Error loading transfer locations:", error);
  }
}

async function saveAdjustment() {
  const type = document.getElementById("adjustmentType").value;
  if (!type) { alert("Please select Adjustment or Transfer"); return; }
  if (type === "ADJUSTMENT") await saveStockAdjustment();
  else if (type === "TRANSFER") await saveStockTransfer();
}

async function saveStockAdjustment() {
  const formData = {
    movement_date: new Date().toISOString(),
    product_id: document.getElementById("adjustmentProduct").value,
    location_id: document.getElementById("adjustmentLocation").value,
    quantity: parseFloat(document.getElementById("adjustmentQuantity").value),
    reason: document.getElementById("adjustmentReason").value,
    reference_number: document.getElementById("adjustmentReference").value,
    notes: document.getElementById("adjustmentNotes").value,
  };

  if (!formData.movement_date || !formData.product_id || !formData.location_id || !formData.quantity || !formData.reason) {
    alert("Please fill in all required fields");
    return;
  }
  if (formData.quantity === 0) { alert("Adjustment quantity cannot be zero"); return; }

  try {
    const response = await fetch("/api/movements/adjustment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(formData),
    });
    if (!response.ok) { const error = await response.json(); alert(error.error || "Failed to save adjustment"); return; }
    alert("Stock adjustment saved successfully!");
    closeAdjustmentModal();
    await loadRecentMovementsWithFilter();
  } catch (error) {
    console.error("Error saving adjustment:", error);
    alert("Error saving adjustment");
  }
}

async function saveStockTransfer() {
  const formData = {
    movement_date: new Date().toISOString(),
    product_id: document.getElementById("transferProduct").value,
    from_location_id: document.getElementById("transferFromLocation").value,
    to_location_id: document.getElementById("transferToLocation").value,
    quantity: parseFloat(document.getElementById("transferQuantity").value),
    reference_number: document.getElementById("adjustmentReference").value,
    notes: document.getElementById("adjustmentNotes").value,
  };

  if (!formData.movement_date || !formData.product_id || !formData.from_location_id || !formData.to_location_id || !formData.quantity) {
    alert("Please fill in all required fields");
    return;
  }
  if (formData.from_location_id === formData.to_location_id) { alert("Cannot transfer to the same location"); return; }
  if (formData.quantity <= 0) { alert("Transfer quantity must be positive"); return; }

  try {
    const response = await fetch("/api/movements/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(formData),
    });
    if (!response.ok) { const error = await response.json(); alert(error.error || "Failed to save transfer"); return; }
    alert("Stock transfer saved successfully!");
    closeAdjustmentModal();
    await loadRecentMovementsWithFilter();
  } catch (error) {
    console.error("Error saving transfer:", error);
    alert("Error saving transfer");
  }
}

// ============================================
// TARE WEIGHT FUNCTIONS
// ============================================
function openTareWeightModal() {
  document.getElementById("tareWeightModal").style.display = "flex";
  document.getElementById("tareWeightForm").reset();
  loadTareWeightDropdowns();
}

function closeTareWeightModal() {
  document.getElementById("tareWeightModal").style.display = "none";
}

async function loadTareWeightDropdowns() {
  try {
    const vehiclesRes = await fetch("/api/vehicles?is_active=true");
    const vehicles = await vehiclesRes.json();
    const tareVehicleSelect = document.getElementById("tareVehicle");
    tareVehicleSelect.innerHTML = '<option value="">Select Vehicle</option>';
    vehicles.forEach((vehicle) => {
      tareVehicleSelect.add(new Option(`${vehicle.registration} - ${vehicle.vehicle_type}`, vehicle.vehicle_id));
    });

    const carriersRes = await fetch("/api/carriers?is_active=true");
    const carriers = await carriersRes.json();
    const tareCarrierSelect = document.getElementById("tareCarrier");
    tareCarrierSelect.innerHTML = '<option value="">Select Carrier</option>';
    carriers.forEach((carrier) => {
      tareCarrierSelect.add(new Option(carrier.carrier_name, carrier.carrier_id));
    });
  } catch (error) {
    console.error("Error loading tare weight dropdowns:", error);
  }
}

async function saveTareWeight() {
  const formData = {
    vehicle_id: parseInt(document.getElementById("tareVehicle").value),
    tare_weight: parseFloat(document.getElementById("tareWeight").value),
    carrier_id: document.getElementById("tareCarrier").value ? parseInt(document.getElementById("tareCarrier").value) : null,
    recorded_by: document.getElementById("tareOperator").value || "OPERATOR",
    notes: document.getElementById("tareNotes").value,
  };

  if (!formData.vehicle_id || !formData.tare_weight) { alert("Please fill in all required fields"); return; }
  if (formData.tare_weight <= 0) { alert("Tare weight must be positive"); return; }

  try {
    const response = await fetch("/api/tare-weights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(formData),
    });
    const result = await response.json();
    if (response.ok && result.success) {
      alert(`✅ Tare weight recorded successfully!\n\nVehicle: ${document.getElementById("tareVehicle").selectedOptions[0].textContent}\nTare Weight: ${formData.tare_weight.toFixed(2)} tonnes\n\nThis will be auto-suggested for sales within the next 12 hours.`);
      closeTareWeightModal();
    } else {
      alert("❌ Error: " + (result.error || "Failed to record tare weight"));
    }
  } catch (error) {
    console.error("Error saving tare weight:", error);
    alert("Error recording tare weight");
  }
}

function setupSalesVehicleListener() {
  const saleVehicleSelect = document.getElementById("saleVehicle");
  if (saleVehicleSelect) {
    saleVehicleSelect.addEventListener("change", async (e) => {
      const vehicleId = e.target.value;
      applyCustomerPickupLock(vehicleId);
      if (vehicleId) await loadRecentTareWeight(vehicleId);
    });
  }
}

// If the chosen vehicle is a Customer Pickup, force Destination to "Customer Pickup" and lock it
function applyCustomerPickupLock(vehicleId) {
  const vehicleSelect = document.getElementById("saleVehicle");
  const deliverySelect = document.getElementById("saleDelivery");
  if (!vehicleSelect || !deliverySelect) return;

  // Read the vehicle type from the selected option's label ("REGO - TYPE").
  // This works for existing vehicles AND ones just added via Quick Add.
  const opt = vehicleSelect.options[vehicleSelect.selectedIndex];
  const label = opt ? opt.text : "";
  const type = label.includes(" - ") ? label.split(" - ").pop().trim() : "";
  const isPickup = type.toUpperCase() === "CUSTOMER_PICKUP";

  if (isPickup) {
    const pickupOption = Array.from(deliverySelect.options).find(
      (o) => o.text.trim().toLowerCase() === "customer pickup"
    );
    deliverySelect.value = pickupOption ? pickupOption.value : "1";
    deliverySelect.dispatchEvent(new Event("change"));
    deliverySelect.disabled = true;
    deliverySelect.style.background = "#e9ecef";
    deliverySelect.style.cursor = "not-allowed";
  } else if (deliverySelect.disabled) {
    deliverySelect.disabled = false;
    deliverySelect.style.background = "";
    deliverySelect.style.cursor = "";
  }
}

async function loadRecentTareWeight(vehicleId) {
  try {
    const response = await fetch(`/api/tare-weights/recent/${vehicleId}?hours=12`);
    const data = await response.json();
    const tareWeightInput = document.getElementById("saleTareWeight");
    const carrierSelect = document.getElementById("saleCarrier");

    if (data.success && data.tare) {
      tareWeightInput.value = parseFloat(data.tare.tare_weight).toFixed(2);
      if (data.tare.carrier_id && carrierSelect) carrierSelect.value = data.tare.carrier_id;

      const existingIndicator = document.getElementById("tareIndicator");
      if (existingIndicator) existingIndicator.remove();

      const indicator = document.createElement("small");
      indicator.id = "tareIndicator";
      indicator.style.color = "#28a745";
      indicator.style.display = "block";
      indicator.style.marginTop = "4px";
      indicator.textContent = `✓ Auto-loaded from registry (${parseFloat(data.tare.hours_ago).toFixed(1)} hours ago)`;
      tareWeightInput.parentElement.appendChild(indicator);
      tareWeightInput.dataset.tareId = data.tare.tare_id;
      calculateNetWeight();
    } else {
      const existingIndicator = document.getElementById("tareIndicator");
      if (existingIndicator) existingIndicator.remove();
      delete tareWeightInput.dataset.tareId;
    }
  } catch (error) {
    console.error("Error loading recent tare weight:", error);
  }
}

function toggleHoursField() {
  const chargeType = document.getElementById("saleDelCT").value;
  const hoursGroup = document.getElementById("hoursFieldGroup");
  const hoursLabel = hoursGroup.querySelector("label");
  const hoursInput = document.getElementById("saleDelHours");
  const hoursSmall = hoursGroup.querySelector("small");

  if (chargeType === "HOURS") {
    hoursGroup.style.display = "block";
    hoursLabel.textContent = "Hours Taken";
    hoursInput.placeholder = "e.g., 4";
    hoursInput.step = "0.5";
    if (hoursSmall) hoursSmall.textContent = "Enter after truck returns";
  } else if (chargeType === "SET") {
    hoursGroup.style.display = "block";
    hoursLabel.textContent = "Set Value ($)";
    hoursInput.placeholder = "e.g., 40";
    hoursInput.step = "0.01";
    if (hoursSmall) hoursSmall.textContent = "Fixed delivery charge amount";
  } else {
    hoursGroup.style.display = "none";
    hoursInput.value = "";
  }
}

async function markTareAsUsed(tareId, docketNumber) {
  if (!tareId) return;
  try {
    await fetch(`/api/tare-weights/${tareId}/mark-used`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ docket_number: docketNumber }),
    });
  } catch (error) {
    console.error("Error marking tare as used:", error);
  }
}

// ============================================
// DELIVERY HOURS MODAL
// ============================================
function openHoursModal(movementId, docketNumber) {
  const modalHTML = `
    <div id="hoursModal" class="modal" style="display: flex;">
      <div class="modal-content" style="max-width: 400px;">
        <div class="modal-header">
          <h2>⏱️ Enter Delivery Hours</h2>
          <button class="modal-close" onclick="closeHoursModal()">×</button>
        </div>
        <p style="margin-bottom: 15px;">Docket: <strong>${docketNumber}</strong></p>
        <div class="form-group">
          <label class="form-label required">Hours Taken</label>
          <input type="number" class="form-control" id="modalDelHours" step="0.5" min="0.5" placeholder="e.g., 4" autofocus />
          <small style="color: #666">Round trip delivery time</small>
        </div>
        <div class="modal-footer">
          <button class="btn-secondary" onclick="closeHoursModal()">Cancel</button>
          <button class="btn-primary" onclick="saveDeliveryHours(${movementId})">💾 Save Hours</button>
        </div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML("beforeend", modalHTML);
}

function closeHoursModal() {
  const modal = document.getElementById("hoursModal");
  if (modal) modal.remove();
}

async function saveDeliveryHours(movementId) {
  const hours = parseFloat(document.getElementById("modalDelHours").value);
  if (!hours || hours <= 0) { alert("Please enter a valid number of hours"); return; }

  try {
    const response = await fetch(`/api/movements/${movementId}/delivery-hours`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ del_hours: hours })
    });
    const result = await response.json();
    if (response.ok) {
      alert(`✅ Delivery hours saved: ${hours} hours`);
      closeHoursModal();
      await loadRecentMovementsWithFilter();
    } else {
      alert("❌ " + (result.error || "Failed to save hours"));
    }
  } catch (error) {
    console.error("Error saving delivery hours:", error);
    alert("Error saving delivery hours");
  }
}

// ============================================
// DEMAND ORDER LINK FOR SALES
// ============================================
async function loadDemandOrdersForSale() {
  try {
    const response = await fetch("/api/demand-orders?status=CONFIRMED");
    const orders = await response.json();
    const pendingRes = await fetch("/api/demand-orders?status=PENDING");
    const pendingOrders = await pendingRes.json();
    const allOrders = [...orders, ...pendingOrders];

    const select = document.getElementById("saleDemandOrder");
    select.innerHTML = '<option value="">No — Manual PO Entry</option>';

    allOrders.forEach(order => {
      const remaining = parseFloat(order.quantity) - parseFloat(order.fulfilled_quantity || 0);
      if (remaining > 0) {
        const option = new Option(
          `${order.order_number} | ${order.customer_name} | ${order.product_name} | ${remaining.toFixed(2)}t remaining${order.po_number ? ' | PO: ' + order.po_number : ''}`,
          order.demand_order_id
        );
        option.dataset.customerId = order.customer_id;
        option.dataset.productId = order.product_id;
        option.dataset.poNumber = order.po_number || '';
        option.dataset.preferredLocationId = order.preferred_location_id || '';
        option.dataset.remaining = remaining;
        select.add(option);
      }
    });
  } catch (error) {
    console.error("Error loading demand orders for sale:", error);
  }
}

function onDemandOrderSelected() {
  const select = document.getElementById("saleDemandOrder");
  const selectedOption = select.selectedOptions[0];
  const refInput = document.getElementById("saleReference");
  const refLabel = document.getElementById("saleReferenceLabel");

  if (select.value && selectedOption.dataset) {
    const customerId = selectedOption.dataset.customerId;
    const productId = selectedOption.dataset.productId;
    const poNumber = selectedOption.dataset.poNumber;
    const preferredLocationId = selectedOption.dataset.preferredLocationId;

    if (customerId) document.getElementById("saleCustomer").value = customerId;
    if (productId) {
      document.getElementById("saleProduct").value = productId;
      loadStockpileDropdown(productId, "saleLocation");
      updateSalePrice();
    }
    if (preferredLocationId) {
      setTimeout(() => {
        const locationSelect = document.getElementById("saleLocation");
        if (locationSelect.querySelector(`option[value="${preferredLocationId}"]`)) {
          locationSelect.value = preferredLocationId;
        }
      }, 500);
    }

    refInput.value = poNumber;
    refInput.style.backgroundColor = "#e8f5e9";
    refLabel.textContent = "PO Number (from Demand)";
  } else {
    refInput.style.backgroundColor = "";
    refLabel.textContent = "Sale Reference / PO";
  }
}
