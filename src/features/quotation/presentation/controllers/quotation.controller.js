export class QuotationController {
  constructor(quotationService) {
    this.quotationService = quotationService;
    this.list = this.list.bind(this);
    this.stats = this.stats.bind(this);
    this.getCompanyProfile = this.getCompanyProfile.bind(this);
    this.listClients = this.listClients.bind(this);
    this.create = this.create.bind(this);
    this.get = this.get.bind(this);
    this.update = this.update.bind(this);
    this.remove = this.remove.bind(this);
    this.duplicate = this.duplicate.bind(this);
    this.changeStatus = this.changeStatus.bind(this);
    this.retryInvoice = this.retryInvoice.bind(this);
    this.recordPayment = this.recordPayment.bind(this);
    this.retryPaymentReceipt = this.retryPaymentReceipt.bind(this);
    this.pdf = this.pdf.bind(this);
  }

  async list(req, res, next) {
    try {
      res.json({ success: true, data: await this.quotationService.list(req.query) });
    } catch (error) { next(error); }
  }

  async stats(_req, res, next) {
    try {
      res.json({ success: true, data: await this.quotationService.getStats() });
    } catch (error) { next(error); }
  }

  async getCompanyProfile(_req, res, next) {
    try {
      res.json({ success: true, data: await this.quotationService.getCompanyProfile() });
    } catch (error) { next(error); }
  }

  async listClients(req, res, next) {
    try {
      res.json({ success: true, data: await this.quotationService.listClients(req.query) });
    } catch (error) { next(error); }
  }

  async create(req, res, next) {
    try {
      const data = await this.quotationService.create(req.body, req.user?.id);
      res.status(201).json({ success: true, data });
    } catch (error) { next(error); }
  }

  async get(req, res, next) {
    try {
      res.json({ success: true, data: await this.quotationService.get(req.params.id) });
    } catch (error) { next(error); }
  }

  async update(req, res, next) {
    try {
      res.json({ success: true, data: await this.quotationService.update(req.params.id, req.body, req.user?.id) });
    } catch (error) { next(error); }
  }

  async remove(req, res, next) {
    try {
      res.json({ success: true, data: await this.quotationService.remove(req.params.id, req.user?.id) });
    } catch (error) { next(error); }
  }

  async duplicate(req, res, next) {
    try {
      const data = await this.quotationService.duplicate(req.params.id, req.user?.id);
      res.status(201).json({ success: true, data });
    } catch (error) { next(error); }
  }

  async changeStatus(req, res, next) {
    try {
      res.json({ success: true, data: await this.quotationService.changeStatus(req.params.id, req.body, req.user?.id) });
    } catch (error) { next(error); }
  }

  async retryInvoice(req, res, next) {
    try {
      res.json({ success: true, data: await this.quotationService.retryInvoice(req.params.id, req.body?.recipientPhone || "") });
    } catch (error) { next(error); }
  }

  async recordPayment(req, res, next) {
    try {
      const data = await this.quotationService.recordPayment(req.params.id, req.body, req.user?.id);
      res.status(201).json({ success: true, data });
    } catch (error) { next(error); }
  }

  async retryPaymentReceipt(req, res, next) {
    try {
      const data = await this.quotationService.retryPaymentReceipt(
        req.params.id,
        req.params.paymentId,
        req.body?.recipientPhone || "",
      );
      res.json({ success: true, data });
    } catch (error) { next(error); }
  }

  async pdf(req, res, next) {
    try {
      const { pdf, filename } = await this.quotationService.getPdf(req.params.id);
      const disposition = req.query.download === "true" ? "attachment" : "inline";
      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
        "Content-Length": String(pdf.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.send(pdf);
    } catch (error) { next(error); }
  }
}
