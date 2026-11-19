import type { Request, Response } from "express";

import { getFinancialRequestKey } from "../../utils/financial-idempotency";
import { getRequestMetadata } from "../../utils/request-metadata";
import { cashAdvancesService } from "./services/cash-advances.service";
import { expenseRoutesService } from "./services/expense-routes.service";
import { paymentsService } from "./services/payments.service";
import { vendorsService } from "./services/vendors.service";

export const directPaymentsController = {
  async listVendors(request: Request, response: Response) {
    const eventVendors = await vendorsService.list(request.auth!.user, String(request.params.eventId));
    response.status(200).json({ eventVendors });
  },

  async proposeVendor(request: Request, response: Response) {
    const { eventVendor, created } = await vendorsService.propose(
      request.auth!.user,
      String(request.params.eventId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(created ? 201 : 200).json({ eventVendor });
  },

  async checkVendor(request: Request, response: Response) {
    const eventVendor = await vendorsService.check(
      request.auth!.user,
      String(request.params.eventVendorId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(200).json({ eventVendor });
  },

  async decideVendor(request: Request, response: Response) {
    const eventVendor = await vendorsService.decide(
      request.auth!.user,
      String(request.params.eventVendorId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(200).json({ eventVendor });
  },

  async setRoute(request: Request, response: Response) {
    const expenseRequest = await expenseRoutesService.setRoute(
      request.auth!.user,
      String(request.params.expenseRequestId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(200).json({ expenseRequest });
  },

  async addQuotation(request: Request, response: Response) {
    const quotation = await expenseRoutesService.addQuotation(
      request.auth!.user,
      String(request.params.expenseRequestId),
      request.body,
      request.file,
      getRequestMetadata(request),
    );
    response.status(201).json({ quotation });
  },

  async deleteQuotation(request: Request, response: Response) {
    await expenseRoutesService.deleteQuotation(request.auth!.user, String(request.params.quotationId), getRequestMetadata(request));
    response.status(200).json({ deleted: true });
  },

  async closeOut(request: Request, response: Response) {
    const expenseRequest = await expenseRoutesService.closeOut(
      request.auth!.user,
      String(request.params.expenseRequestId),
      request.body.reason,
      getRequestMetadata(request),
    );
    response.status(200).json({ expenseRequest });
  },

  async recordPayment(request: Request, response: Response) {
    const files = request.files as Record<string, Express.Multer.File[] | undefined> | undefined;
    const payment = await paymentsService.recordPayment(
      request.auth!.user,
      request.body,
      { invoiceDocument: files?.invoiceDocument?.[0], paymentProof: files?.paymentProof?.[0] },
      getFinancialRequestKey(request),
      getRequestMetadata(request),
    );
    response.status(201).json({ payment });
  },

  async confirmPayment(request: Request, response: Response) {
    const payment = await paymentsService.confirmPayment(request.auth!.user, String(request.params.expenseRecordId), getRequestMetadata(request));
    response.status(200).json({ payment });
  },

  async rejectPayment(request: Request, response: Response) {
    const payment = await paymentsService.rejectPayment(
      request.auth!.user,
      String(request.params.expenseRecordId),
      request.body.reason,
      getRequestMetadata(request),
    );
    response.status(200).json({ payment });
  },

  async listCashAdvances(request: Request, response: Response) {
    const cashAdvances = await cashAdvancesService.list(request.auth!.user, String(request.params.eventId));
    response.status(200).json({ cashAdvances });
  },

  async issueCashAdvance(request: Request, response: Response) {
    const cashAdvance = await cashAdvancesService.issue(request.auth!.user, request.body, getRequestMetadata(request));
    response.status(201).json({ cashAdvance });
  },

  async getCashAdvance(request: Request, response: Response) {
    const cashAdvance = await cashAdvancesService.get(request.auth!.user, String(request.params.cashAdvanceId));
    response.status(200).json({ cashAdvance });
  },

  async addCashLine(request: Request, response: Response) {
    const cashAdvance = await cashAdvancesService.addLine(
      request.auth!.user,
      String(request.params.cashAdvanceId),
      request.body,
      request.file,
      getRequestMetadata(request),
    );
    response.status(201).json({ cashAdvance });
  },

  async removeCashLine(request: Request, response: Response) {
    await cashAdvancesService.removeLine(request.auth!.user, String(request.params.lineId), getRequestMetadata(request));
    response.status(200).json({ deleted: true });
  },

  async submitCashAdvance(request: Request, response: Response) {
    const cashAdvance = await cashAdvancesService.submit(request.auth!.user, String(request.params.cashAdvanceId), getRequestMetadata(request));
    response.status(200).json({ cashAdvance });
  },

  async checkCashLine(request: Request, response: Response) {
    const cashAdvance = await cashAdvancesService.checkLine(
      request.auth!.user,
      String(request.params.lineId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(200).json({ cashAdvance });
  },

  async recordCashReturn(request: Request, response: Response) {
    const cashAdvance = await cashAdvancesService.recordReturn(
      request.auth!.user,
      String(request.params.cashAdvanceId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(200).json({ cashAdvance });
  },

  async sendBackCashAdvance(request: Request, response: Response) {
    const cashAdvance = await cashAdvancesService.sendBack(
      request.auth!.user,
      String(request.params.cashAdvanceId),
      request.body.note,
      getRequestMetadata(request),
    );
    response.status(200).json({ cashAdvance });
  },

  async settleCashAdvance(request: Request, response: Response) {
    const cashAdvance = await cashAdvancesService.settle(
      request.auth!.user,
      String(request.params.cashAdvanceId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(200).json({ cashAdvance });
  },
};
